import { Request, Response } from "express";
import pool from "../config/database";

// ==========================================
// HELPERS
// ==========================================

// Validate YYYY-MM-DD and ensure it is a real calendar date
const isValidDate = (date: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const [year, month, day] = date.split("-").map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));

  return (
    parsedDate.getUTCFullYear() === year &&
    parsedDate.getUTCMonth() === month - 1 &&
    parsedDate.getUTCDate() === day
  );
};

// Remove spaces and hyphens from phone numbers
const normalizePhoneNumber = (phone: string): string => {
  return phone.replace(/[\s-]/g, "");
};

// Phone number must contain exactly 9 digits
const isValidPhoneNumber = (phone: string): boolean => {
  return /^\d{9}$/.test(normalizePhoneNumber(phone));
};

// Validate time in HH:mm or HH:mm:ss format
const isValidTime = (time: string): boolean => {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(time);
};

// Convert time to HH:mm
const normalizeTime = (time: string): string => {
  return time.slice(0, 5);
};

// Convert a DB date (Date object or string) to YYYY-MM-DD
const toDateString = (value: any): string => {
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
};

// Treat null / "" / "null" / "undefined" as "not provided"
const clean = (v: any) =>
  v === null || v === "" || v === "null" || v === "undefined" ? undefined : v;

// Check whether the date is today or in the future in Pakistan
const isTodayOrFutureDate = (date: string): boolean => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const year = parts.find(p => p.type === "year")?.value;
  const month = parts.find(p => p.type === "month")?.value;
  const day = parts.find(p => p.type === "day")?.value;

  const today = `${year}-${month}-${day}`;

  return date >= today;
};


// ==========================================
// 1. CHECK RESERVATION AVAILABILITY
// ==========================================

export const checkAvailability = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { date, time, guests } = req.query;

    if (
      typeof date !== "string" ||
      typeof time !== "string" ||
      !isValidDate(date) ||
      !isTodayOrFutureDate(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      !/^[1-9]\d*$/.test(String(guests))
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide a valid reservation date (today or a future date), time and guest count."
      });
      return;
    }

    const guestCount = Number(guests);
    const requestedTime = `${time}:00`;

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

    if (guestCount > restaurant.total_capacity) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The requested number of guests exceeds restaurant capacity."
      });
      return;
    }

    const parsedDate = new Date(`${date}T00:00:00Z`);
    const dayOfWeek = (parsedDate.getUTCDay() + 6) % 7;

    const [hoursRows]: any = await pool.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [restaurant.id, dayOfWeek]
    );

    if (hoursRows.length === 0 || hoursRows[0].is_closed) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The restaurant is closed on this day."
      });
      return;
    }

    const [endRows]: any = await pool.query(
      "SELECT ADDTIME(?, SEC_TO_TIME(? * 60)) AS end_time",
      [requestedTime, restaurant.reservation_duration_minutes]
    );

    const endTime = endRows[0].end_time;

    if (
      requestedTime < String(hoursRows[0].open_time).slice(0, 8) ||
      endTime > String(hoursRows[0].close_time).slice(0, 8)
    ) {
      res.status(200).json({
        success: true,
        available: false,
        message: "The requested time is outside opening hours."
      });
      return;
    }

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
      [restaurant.id, date, endTime, requestedTime]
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
        reservationDuration: restaurant.reservation_duration_minutes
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
    } = req.body || {};

    const normalizedPhone =
      typeof customerPhone === "string"
        ? normalizePhoneNumber(customerPhone)
        : "";

    if (
      typeof customerName !== "string" ||
      !customerName.trim() ||
      typeof customerPhone !== "string" ||
      !isValidPhoneNumber(customerPhone) ||
      typeof date !== "string" ||
      typeof time !== "string" ||
      typeof guests !== "number" ||
      !Number.isInteger(guests) ||
      guests < 1 ||
      !isValidDate(date) ||
      !isTodayOrFutureDate(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide valid reservation details. The phone number must contain exactly 9 digits, and the reservation date must be today or in the future."
      });
      return;
    }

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
    const parsedDate = new Date(`${date}T00:00:00Z`);
    const dayOfWeek = (parsedDate.getUTCDay() + 6) % 7;

    const [dayRows]: any = await pool.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [restaurant.id, dayOfWeek]
    );

    if (dayRows.length === 0 || dayRows[0].is_closed) {
      res.status(409).json({
        success: false,
        message: "Restaurant is closed on this day."
      });
      return;
    }

    const requestedTime = `${time}:00`;

    const [dateCheck]: any = await pool.query(
      `SELECT
        CASE WHEN ? < ? OR
          ADDTIME(?, SEC_TO_TIME(? * 60)) > ?
        THEN 0 ELSE 1 END AS within_hours`,
      [
        requestedTime,
        dayRows[0].open_time,
        requestedTime,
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
        requestedTime,
        restaurant.reservation_duration_minutes,
        requestedTime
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
        normalizedPhone,
        date,
        requestedTime,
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
        customerPhone: normalizedPhone,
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
  let connection: any;
  let transactionStarted = false;

  try {
    console.log("VAPI REQUEST BODY:", req.body);

    const body = req.body || {};
    const { customerPhone, originalDate, originalTime } = body;

    // Vapi may send null / "" / numbers as strings, so clean them first
    const date = clean(body.date);
    const time = clean(body.time);
    const guests =
      clean(body.guests) !== undefined ? Number(body.guests) : undefined;

    const normalizedPhone =
      typeof customerPhone === "string"
        ? normalizePhoneNumber(customerPhone)
        : "";

    if (
      typeof customerPhone !== "string" ||
      !isValidPhoneNumber(customerPhone) ||
      typeof originalDate !== "string" ||
      !isValidDate(originalDate) ||
      typeof originalTime !== "string" ||
      !isValidTime(originalTime)
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide a valid 9-digit customer phone number and original reservation date and time."
      });
      return;
    }

    const normalizedOriginalTime = normalizeTime(originalTime);

    // At least one new field must be provided
    if (date === undefined && time === undefined && guests === undefined) {
      res.status(400).json({
        success: false,
        message: "Please provide at least one field to modify."
      });
      return;
    }

    if (
      (date !== undefined &&
        (typeof date !== "string" || !isValidDate(date))) ||
      (time !== undefined &&
        (typeof time !== "string" || !isValidTime(time))) ||
      (guests !== undefined &&
        (!Number.isInteger(guests) || guests < 1))
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid new date, time or guest count."
      });
      return;
    }

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    // Find the original reservation
    const [reservationRows]: any = await connection.query(
      `SELECT *
       FROM reservations
       WHERE customer_phone = ?
       AND reservation_date = ?
       AND reservation_time = ?
       AND status IN ('pending', 'confirmed')
       FOR UPDATE`,
      [
        normalizedPhone,
        originalDate,
        `${normalizedOriginalTime}:00`
      ]
    );

    if (reservationRows.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      res.status(404).json({
        success: false,
        message: "No active reservation was found with these details."
      });
      return;
    }

    if (reservationRows.length > 1) {
      await connection.rollback();
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: "Multiple reservations match these details. Please clarify the booking with the customer."
      });
      return;
    }

    const reservation = reservationRows[0];
    const reservationId = reservation.id;

    const newDate = date || toDateString(reservation.reservation_date);

    const newTime =
      time ? normalizeTime(time) : String(reservation.reservation_time).slice(0, 5);

    const newGuests = guests ?? reservation.guest_count;
    const duration = reservation.duration_minutes;

    // Only check the date if the caller actually asked to change it
    if (date !== undefined && !isTodayOrFutureDate(newDate)) {
      await connection.rollback();
      transactionStarted = false;

      res.status(400).json({
        success: false,
        message: "The new reservation date must be today or in the future."
      });
      return;
    }

    const parsedDate = new Date(`${newDate}T00:00:00Z`);
    const dayOfWeek = (parsedDate.getUTCDay() + 6) % 7;

    // Lock restaurant row
    const [restaurantRows]: any = await connection.query(
      `SELECT id, total_capacity
       FROM restaurants
       WHERE id = ?
       FOR UPDATE`,
      [reservation.restaurant_id]
    );

    if (restaurantRows.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      res.status(404).json({
        success: false,
        message: "Restaurant not found."
      });
      return;
    }

    const restaurant = restaurantRows[0];

    if (newGuests > restaurant.total_capacity) {
      await connection.rollback();
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: "Guest count exceeds restaurant capacity."
      });
      return;
    }

    // Check opening hours
    const [hoursRows]: any = await connection.query(
      `SELECT open_time, close_time, is_closed
       FROM restaurant_hours
       WHERE restaurant_id = ?
       AND day_of_week = ?`,
      [restaurant.id, dayOfWeek]
    );

    if (hoursRows.length === 0 || hoursRows[0].is_closed) {
      await connection.rollback();
      transactionStarted = false;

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
      endTime > String(hoursRows[0].close_time).slice(0, 8)
    ) {
      await connection.rollback();
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: "Requested time is outside opening hours."
      });
      return;
    }

    // Check capacity, excluding the current reservation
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
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: "Not enough seating capacity for this time.",
        availableSeats
      });
      return;
    }

    // Update reservation
    await connection.query(
      `UPDATE reservations
       SET reservation_date = ?,
           reservation_time = ?,
           guest_count = ?
       WHERE id = ?`,
      [newDate, requestedTime, newGuests, reservationId]
    );

    await connection.commit();
    transactionStarted = false;

    res.status(200).json({
      success: true,
      message: "Reservation modified successfully.",
      data: {
        customerName: reservation.customer_name,
        customerPhone: normalizedPhone,
        date: newDate,
        time: newTime,
        guests: newGuests,
        status: reservation.status
      }
    });

  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
    }

    console.error("Error modifying reservation:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });

  } finally {
    if (connection) {
      connection.release();
    }
  }
};


// ==========================================
// 4. CANCEL RESERVATION
// ==========================================

export const cancelReservation = async (
  req: Request,
  res: Response
): Promise<void> => {
  let connection: any;
  let transactionStarted = false;

  try {
    console.log("CANCEL REQUEST BODY:", req.body);

    const body = req.body || {};

    const customerPhone = body.customerPhone;
    const originalDate = body.originalDate;
    const originalTime = body.originalTime;

    const normalizedPhone =
      typeof customerPhone === "string"
        ? normalizePhoneNumber(customerPhone)
        : "";

    if (
      typeof customerPhone !== "string" ||
      !isValidPhoneNumber(customerPhone) ||
      typeof originalDate !== "string" ||
      !isValidDate(originalDate) ||
      typeof originalTime !== "string" ||
      !isValidTime(originalTime)
    ) {
      res.status(400).json({
        success: false,
        message: "Please provide a valid 9-digit customer phone number and original reservation date and time."
      });
      return;
    }

    const normalizedOriginalTime = normalizeTime(originalTime);

    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [reservationRows]: any = await connection.query(
      `SELECT *
       FROM reservations
       WHERE customer_phone = ?
       AND reservation_date = ?
       AND reservation_time = ?
       AND status IN ('pending', 'confirmed')
       FOR UPDATE`,
      [
        normalizedPhone,
        originalDate,
        `${normalizedOriginalTime}:00`
      ]
    );

    if (reservationRows.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      res.status(404).json({
        success: false,
        message: "No active reservation was found with these details."
      });
      return;
    }

    if (reservationRows.length > 1) {
      await connection.rollback();
      transactionStarted = false;

      res.status(409).json({
        success: false,
        message: "Multiple reservations match these details. Please clarify the booking with the customer."
      });
      return;
    }

    const reservation = reservationRows[0];

    await connection.query(
      `UPDATE reservations
       SET status = 'cancelled'
       WHERE id = ?`,
      [reservation.id]
    );

    await connection.commit();
    transactionStarted = false;

    res.status(200).json({
      success: true,
      message: "Reservation cancelled successfully.",
      data: {
        customerName: reservation.customer_name,
        customerPhone: normalizedPhone,
        date: toDateString(reservation.reservation_date),
        time: String(reservation.reservation_time).slice(0, 5),
        guests: reservation.guest_count,
        status: "cancelled"
      }
    });

  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
    }

    console.error("Error cancelling reservation:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error."
    });

  } finally {
    if (connection) {
      connection.release();
    }
  }
};