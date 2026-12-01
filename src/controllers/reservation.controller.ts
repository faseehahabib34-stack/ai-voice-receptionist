
import { Request, Response } from "express";
import pool from "../config/database";

// ==========================================
// 1. CHECK RESERVATION AVAILABILITY
// ==========================================

export const checkAvailability = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { date, time, guests } = req.query;

    // Validate input
    if (
      typeof date !== "string" ||
      typeof time !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^\d{2}:\d{2}$/.test(time) ||
      !/^[1-9]\d*$/.test(String(guests))
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide a valid date, time and guest count."
      });
      return;
    }

    const [year, month, day] = date.split("-").map(Number);
    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    if (
      parsedDate.getUTCFullYear() !== year ||
      parsedDate.getUTCMonth() !== month - 1 ||
      parsedDate.getUTCDate() !== day
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid reservation date."
      });
      return;
    }

    const guestCount = Number(guests);
    const requestedTime = `${time}:00`;

    // Get restaurant information
    const [restaurantRows]: any = await pool.query(
      `SELECT id, total_capacity, reservation_duration_minutes
       FROM restaurants
       ORDER BY id ASC
       LIMIT 1`
    );

    if (restaurantRows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Restaurant not found."
      });
      return;
    }

    const restaurant = restaurantRows[0];
    const restaurantId = restaurant.id;

    if (guestCount > restaurant.total_capacity) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The requested number of guests exceeds restaurant capacity."
      });
      return;
    }

    // Database: Monday = 0, Sunday = 6
    const dayOfWeek = (parsedDate.getUTCDay() + 6) % 7;

    // Get opening hours
    const [hoursRows]: any = await pool.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [restaurantId, dayOfWeek]
    );

    if (hoursRows.length === 0 || hoursRows[0].is_closed) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The restaurant is closed on this day."
      });
      return;
    }

    const openingTime = hoursRows[0].open_time;
    const closingTime = hoursRows[0].close_time;
    const duration = restaurant.reservation_duration_minutes;

    // Calculate reservation end time
    const [endRows]: any = await pool.query(
      "SELECT ADDTIME(?, SEC_TO_TIME(? * 60)) AS end_time",
      [requestedTime, duration]
    );

    const endTime = endRows[0].end_time;

    if (requestedTime < openingTime || endTime > closingTime) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The requested time is outside opening hours."
      });
      return;
    }

    // Check overlapping reservations
    const [bookingRows]: any = await pool.query(
      `SELECT COALESCE(SUM(guest_count), 0) AS occupied_seats
       FROM reservations
       WHERE restaurant_id = ?
       AND reservation_date = ?
       AND status IN ('pending', 'confirmed')
       AND reservation_time < ?
       AND ADDTIME(
         reservation_time,
         SEC_TO_TIME(duration_minutes * 60)
       ) > ?`,
      [restaurantId, date, endTime, requestedTime]
    );

    const occupiedSeats = Number(bookingRows[0].occupied_seats);
    const availableSeats = restaurant.total_capacity - occupiedSeats;

    if (guestCount > availableSeats) {
      res.status(200).json({
        success: true,
        available: false,
        message: "Not enough seating capacity for this time.",
        availableSeats
      });
      return;
    }

    res.status(200).json({
      success: true,
      available: true,
      message: "The requested reservation time is available.",
      data: {
        date,
        time,
        guests: guestCount,
        availableSeats,
        reservationDuration: duration
      }
    });

  } catch (error) {
    console.error("Error checking reservation availability:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};


// ==========================================
// 2. CREATE RESERVATION
// ==========================================

export const createReservation = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      customerName,
      customerPhone,
      date,
      time,
      guests
    } = req.body;

    // Validate required fields
    if (
      typeof customerName !== "string" ||
      !customerName.trim() ||
      typeof customerPhone !== "string" ||
      !customerPhone.trim() ||
      typeof date !== "string" ||
      typeof time !== "string" ||
      typeof guests !== "number" ||
      !Number.isInteger(guests) ||
      guests < 1 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^\d{2}:\d{2}$/.test(time)
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide valid reservation details."
      });
      return;
    }

    // Get restaurant information
    const [restaurantRows]: any = await pool.query(
      `SELECT id, total_capacity, reservation_duration_minutes
       FROM restaurants
       ORDER BY id ASC
       LIMIT 1`
    );

    if (restaurantRows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Restaurant not found."
      });
      return;
    }

    const restaurant = restaurantRows[0];

    // Get opening hours for requested day
    const [dayRows]: any = await pool.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [
        restaurant.id,
        (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
      ]
    );

    if (dayRows.length === 0 || dayRows[0].is_closed) {
      res.status(409).json({
        success: false,
        message: "Restaurant is closed on this day."
      });
      return;
    }

    // Check reservation time against opening hours
    const [dateCheck]: any = await pool.query(
      `SELECT
        CASE WHEN ? < ? OR
          ADDTIME(?, SEC_TO_TIME(? * 60)) > ?
        THEN 0 ELSE 1 END AS within_hours`,
      [
        `${time}:00`,
        dayRows[0].open_time,
        `${time}:00`,
        restaurant.reservation_duration_minutes,
        dayRows[0].close_time
      ]
    );

    if (!dateCheck[0].within_hours) {
      res.status(409).json({
        success: false,
        message: "Requested time is outside opening hours."
      });
      return;
    }

    // Check existing overlapping reservations
    const [bookingRows]: any = await pool.query(
      `SELECT COALESCE(SUM(guest_count), 0) AS occupied_seats
       FROM reservations
       WHERE restaurant_id = ?
       AND reservation_date = ?
       AND status IN ('pending', 'confirmed')
       AND reservation_time < ADDTIME(?, SEC_TO_TIME(? * 60))
       AND ADDTIME(
         reservation_time,
         SEC_TO_TIME(duration_minutes * 60)
       ) > ?`,
      [
        restaurant.id,
        date,
        `${time}:00`,
        restaurant.reservation_duration_minutes,
        `${time}:00`
      ]
    );

    const availableSeats =
      restaurant.total_capacity - Number(bookingRows[0].occupied_seats);

    if (guests > availableSeats) {
      res.status(409).json({
        success: false,
        message: "Not enough seating capacity for this time.",
        availableSeats
      });
      return;
    }

    // Save reservation in MySQL
    const [result]: any = await pool.query(
      `INSERT INTO reservations (
        restaurant_id,
        customer_name,
        customer_phone,
        reservation_date,
        reservation_time,
        guest_count,
        duration_minutes,
        status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
      [
        restaurant.id,
        customerName.trim(),
        customerPhone.trim(),
        date,
        `${time}:00`,
        guests,
        restaurant.reservation_duration_minutes
      ]
    );

    res.status(201).json({
      success: true,
      message: "Reservation created successfully.",
      data: {
        reservationId: result.insertId,
        customerName: customerName.trim(),
        date,
        time,
        guests,
        status: "confirmed"
      }
    });

  } catch (error) {
    console.error("Error creating reservation:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });
  }
};

