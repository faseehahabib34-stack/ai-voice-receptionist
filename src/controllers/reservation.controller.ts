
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
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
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
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide valid reservation details."
      });
      return;
    }

    // Validate actual calendar date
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

    // Get opening hours
    const [dayRows]: any = await pool.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [
        restaurant.id,
        (parsedDate.getUTCDay() + 6) % 7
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


// ==========================================
// 3. MODIFY RESERVATION
// ==========================================

export const modifyReservation = async (
  req: Request,
  res: Response
): Promise<void> => {
  const connection = await pool.getConnection();

  try {
    const reservationId = Number(req.params.id);
    const { customerPhone, date, time, guests } = req.body;

    if (
      !Number.isSafeInteger(reservationId) ||
      reservationId < 1 ||
      typeof customerPhone !== "string" ||
      !customerPhone.trim()
    ) {
      res.status(400).json({
        success: false,
        message: "Valid reservation ID and customer phone are required."
      });
      return;
    }

    if (date === undefined && time === undefined && guests === undefined) {
      res.status(400).json({
        success: false,
        message: "Please provide at least one field to modify."
      });
      return;
    }

    if (
      (date !== undefined &&
        (typeof date !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date))) ||
      (time !== undefined &&
        (typeof time !== "string" ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) ||
      (guests !== undefined &&
        (typeof guests !== "number" ||
          !Number.isInteger(guests) ||
          guests < 1))
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid date, time or guest count."
      });
      return;
    }

    // Validate actual calendar date
    if (date !== undefined) {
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
    }

    await connection.beginTransaction();

    // Lock reservation
    const [reservationRows]: any = await connection.query(
      `SELECT *
       FROM reservations
       WHERE id = ?
       FOR UPDATE`,
      [reservationId]
    );

    if (reservationRows.length === 0) {
      await connection.rollback();

      res.status(404).json({
        success: false,
        message: "Reservation not found."
      });
      return;
    }

    const reservation = reservationRows[0];

    // Verify customer
    if (reservation.customer_phone.trim() !== customerPhone.trim()) {
      await connection.rollback();

      res.status(403).json({
        success: false,
        message: "You are not authorized to modify this reservation."
      });
      return;
    }

    if (!["pending", "confirmed"].includes(reservation.status)) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "This reservation cannot be modified."
      });
      return;
    }

    const newDate = date ?? reservation.reservation_date;
    const newTime =
      time ?? String(reservation.reservation_time).slice(0, 5);
    const newGuests = guests ?? reservation.guest_count;
    const duration = reservation.duration_minutes;

    // Validate date again after retrieving existing values
    const [year, month, day] = String(newDate).slice(0, 10)
      .split("-").map(Number);

    const parsedDate = new Date(Date.UTC(year, month - 1, day));

    if (
      parsedDate.getUTCFullYear() !== year ||
      parsedDate.getUTCMonth() !== month - 1 ||
      parsedDate.getUTCDate() !== day
    ) {
      await connection.rollback();

      res.status(400).json({
        success: false,
        message: "Invalid reservation date."
      });
      return;
    }

    // Lock restaurant row to coordinate capacity changes
    const [restaurantRows]: any = await connection.query(
      `SELECT id, total_capacity
       FROM restaurants
       WHERE id = ?
       FOR UPDATE`,
      [reservation.restaurant_id]
    );

    if (restaurantRows.length === 0) {
      await connection.rollback();

      res.status(404).json({
        success: false,
        message: "Restaurant not found."
      });
      return;
    }

    const restaurant = restaurantRows[0];

    if (newGuests > restaurant.total_capacity) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "Guest count exceeds restaurant capacity."
      });
      return;
    }

    // Get opening hours
    const dayOfWeek = (parsedDate.getUTCDay() + 6) % 7;

    const [hoursRows]: any = await connection.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [restaurant.id, dayOfWeek]
    );

    if (hoursRows.length === 0 || hoursRows[0].is_closed) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "Restaurant is closed on this day."
      });
      return;
    }

    const requestedTime = `${newTime}:00`;

    const [endRows]: any = await connection.query(
      "SELECT ADDTIME(?, SEC_TO_TIME(? * 60)) AS end_time",
      [requestedTime, duration]
    );

    const endTime = endRows[0].end_time;

    if (
      requestedTime < String(hoursRows[0].open_time).slice(0, 8) ||
      endTime > hoursRows[0].close_time
    ) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "Requested time is outside opening hours."
      });
      return;
    }

    // Check overlapping reservations, excluding current reservation
    const [bookingRows]: any = await connection.query(
      `SELECT COALESCE(SUM(guest_count), 0) AS occupied_seats
       FROM reservations
       WHERE restaurant_id = ?
       AND reservation_date = ?
       AND id != ?
       AND status IN ('pending', 'confirmed')
       AND reservation_time < ?
       AND ADDTIME(
         reservation_time,
         SEC_TO_TIME(duration_minutes * 60)
       ) > ?`,
      [
        restaurant.id,
        newDate,
        reservationId,
        endTime,
        requestedTime
      ]
    );

    const occupiedSeats = Number(bookingRows[0].occupied_seats);
    const availableSeats = restaurant.total_capacity - occupiedSeats;

    if (newGuests > availableSeats) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "Not enough seating capacity for this time.",
        availableSeats
      });
      return;
    }

    // Update existing reservation
    await connection.query(
      `UPDATE reservations
       SET reservation_date = ?,
           reservation_time = ?,
           guest_count = ?
       WHERE id = ?`,
      [newDate, requestedTime, newGuests, reservationId]
    );

    await connection.commit();

    res.status(200).json({
      success: true,
      message: "Reservation modified successfully.",
      data: {
        reservationId,
        customerName: reservation.customer_name,
        customerPhone: reservation.customer_phone,
        date: String(newDate).slice(0, 10),
        time: newTime,
        guests: newGuests,
        status: reservation.status
      }
    });

  } catch (error) {
    if (connection) {
      await connection.rollback();
    }

    console.error("Error modifying reservation:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });

  } finally {
    connection.release();
  }
};


// ==========================================
// 4. CANCEL RESERVATION
// ==========================================

export const cancelReservation = async (
  req: Request,
  res: Response
): Promise<void> => {
  const connection = await pool.getConnection();

  try {
    const reservationId = Number(req.params.id);
    const { customerPhone } = req.body;

    if (
      !Number.isSafeInteger(reservationId) ||
      reservationId < 1 ||
      typeof customerPhone !== "string" ||
      !customerPhone.trim()
    ) {
      res.status(400).json({
        success: false,
        message: "Valid reservation ID and customer phone are required."
      });
      return;
    }

    await connection.beginTransaction();

    // Find and lock reservation
    const [reservationRows]: any = await connection.query(
      `SELECT *
       FROM reservations
       WHERE id = ?
       FOR UPDATE`,
      [reservationId]
    );

    if (reservationRows.length === 0) {
      await connection.rollback();

      res.status(404).json({
        success: false,
        message: "Reservation not found."
      });
      return;
    }

    const reservation = reservationRows[0];

    // Verify customer
    if (reservation.customer_phone.trim() !== customerPhone.trim()) {
      await connection.rollback();

      res.status(403).json({
        success: false,
        message: "You are not authorized to cancel this reservation."
      });
      return;
    }

    if (reservation.status === "cancelled") {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "This reservation is already cancelled."
      });
      return;
    }

    if (!["pending", "confirmed"].includes(reservation.status)) {
      await connection.rollback();

      res.status(409).json({
        success: false,
        message: "This reservation cannot be cancelled."
      });
      return;
    }

    // Mark as cancelled; preserve reservation history
    await connection.query(
      `UPDATE reservations
       SET status = 'cancelled'
       WHERE id = ?`,
      [reservationId]
    );

    await connection.commit();

    res.status(200).json({
      success: true,
      message: "Reservation cancelled successfully.",
      data: {
        reservationId,
        customerName: reservation.customer_name,
        date: String(reservation.reservation_date).slice(0, 10),
        time: String(reservation.reservation_time).slice(0, 5),
        guests: reservation.guest_count,
        status: "cancelled"
      }
    });

  } catch (error) {
    await connection.rollback();

    console.error("Error cancelling reservation:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });

  } finally {
    connection.release();
  }
};
