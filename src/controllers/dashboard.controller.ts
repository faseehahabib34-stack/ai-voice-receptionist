import { Request, Response } from "express";
import pool from "../config/database";
import { RowDataPacket } from "mysql2";

// Resolve the restaurant automatically from the existing restaurants table.
// This follows the same single-restaurant selection used by the current
// restaurant, menu, hours, reservation, and call-log backend controllers.
async function getRestaurantId(res: Response): Promise<number | null> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM restaurants ORDER BY id ASC LIMIT 1"
    );

    if (!rows.length) {
      res.status(404).json({
        error: "No restaurant was found in the restaurants table. Add a restaurant record before loading the dashboard."
      });
      return null;
    }

    const id = Number(rows[0].id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(500).json({ error: "The restaurant record has an invalid ID." });
      return null;
    }
    return id;
  } catch (error) {
    console.error("Dashboard restaurant lookup error:", error);
    res.status(500).json({ error: "Could not identify the restaurant from the database." });
    return null;
  }
}

function getLimit(value: unknown, fallback = 50): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.floor(parsed), 1), 200);
}

export async function getDashboardOverview(_req: Request, res: Response) {
  const restaurantId = await getRestaurantId(res);
  if (!restaurantId) return;

  try {
    const [[calls]] = await pool.query<RowDataPacket[]>(
      `SELECT
        COUNT(*) AS total_calls,
        COALESCE(SUM(duration_seconds), 0) AS total_duration_seconds
       FROM call_logs WHERE restaurant_id = ?`,
      [restaurantId]
    );

    const [[reservations]] = await pool.query<RowDataPacket[]>(
      `SELECT
        COUNT(*) AS total_reservations,
        SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_reservations,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_reservations
       FROM reservations WHERE restaurant_id = ?`,
      [restaurantId]
    );

    res.json({
      calls: {
        total: Number(calls.total_calls || 0),
        totalDurationSeconds: Number(calls.total_duration_seconds || 0)
      },
      reservations: {
        total: Number(reservations.total_reservations || 0),
        confirmed: Number(reservations.confirmed_reservations || 0),
        cancelled: Number(reservations.cancelled_reservations || 0)
      }
    });
  } catch (error) {
    console.error("Dashboard overview error:", error);
    res.status(500).json({ error: "Could not load dashboard overview." });
  }
}

export async function getDashboardCalls(req: Request, res: Response) {
  const restaurantId = await getRestaurantId(res);
  if (!restaurantId) return;

  try {
    const limit = getLimit(req.query.limit);
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, restaurant_id, vapi_call_id, caller_phone, call_status,
              duration_seconds, transcript, summary, started_at, ended_at, created_at
       FROM call_logs
       WHERE restaurant_id = ?
       ORDER BY started_at DESC, id DESC
       LIMIT ?`,
      [restaurantId, limit]
    );
    res.json({ data: rows });
  } catch (error) {
    console.error("Dashboard calls error:", error);
    res.status(500).json({ error: "Could not load call logs." });
  }
}

export async function getDashboardReservations(req: Request, res: Response) {
  const restaurantId = await getRestaurantId(res);
  if (!restaurantId) return;

  try {
    const limit = getLimit(req.query.limit);
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const allowedStatuses = ["confirmed", "cancelled", "pending"];

    let sql = `SELECT id, restaurant_id, customer_name, customer_phone,
                      reservation_date, reservation_time, guest_count,
                      duration_minutes, status, notes, created_at, updated_at
               FROM reservations WHERE restaurant_id = ?`;
    const params: (number | string)[] = [restaurantId];

    if (status && allowedStatuses.includes(status)) {
      sql += " AND status = ?";
      params.push(status);
    }

    sql += " ORDER BY reservation_date DESC, reservation_time DESC, id DESC LIMIT ?";
    params.push(limit);

    const [rows] = await pool.query<RowDataPacket[]>(sql, params);
    res.json({ data: rows });
  } catch (error) {
    console.error("Dashboard reservations error:", error);
    res.status(500).json({ error: "Could not load reservations." });
  }
}

// A customer list is derived from phone numbers in the two existing tables.
// A name is available only when it exists in the reservations table.
export async function getDashboardCustomers(_req: Request, res: Response) {
  const restaurantId = await getRestaurantId(res);
  if (!restaurantId) return;

  try {
    const [callRows] = await pool.query<RowDataPacket[]>(
      `SELECT caller_phone AS phone, NULL AS customer_name, started_at AS activity_at
       FROM call_logs
       WHERE restaurant_id = ? AND caller_phone IS NOT NULL AND caller_phone <> ''`,
      [restaurantId]
    );

    const [reservationRows] = await pool.query<RowDataPacket[]>(
      `SELECT customer_phone AS phone, customer_name, updated_at AS activity_at
       FROM reservations
       WHERE restaurant_id = ? AND customer_phone IS NOT NULL AND customer_phone <> ''`,
      [restaurantId]
    );

    const customers = new Map<string, {
      phone: string;
      customer_name: string | null;
      total_calls: number;
      total_reservations: number;
      last_activity: string | Date | null;
    }>();

    for (const row of callRows) {
      const phone = String(row.phone);
      const customer = customers.get(phone) || {
        phone, customer_name: null, total_calls: 0,
        total_reservations: 0, last_activity: null
      };
      customer.total_calls += 1;
      if (!customer.last_activity || new Date(String(row.activity_at)).getTime() > new Date(String(customer.last_activity)).getTime()) {
        customer.last_activity = row.activity_at;
      }
      customers.set(phone, customer);
    }

    for (const row of reservationRows) {
      const phone = String(row.phone);
      const customer = customers.get(phone) || {
        phone, customer_name: null, total_calls: 0,
        total_reservations: 0, last_activity: null
      };
      customer.total_reservations += 1;
      if (row.customer_name) customer.customer_name = String(row.customer_name);
      if (!customer.last_activity || new Date(String(row.activity_at)).getTime() > new Date(String(customer.last_activity)).getTime()) {
        customer.last_activity = row.activity_at;
      }
      customers.set(phone, customer);
    }

    res.json({ data: Array.from(customers.values()).sort((a, b) =>
      String(b.last_activity || "").localeCompare(String(a.last_activity || ""))
    ) });
  } catch (error) {
    console.error("Dashboard customers error:", error);
    res.status(500).json({ error: "Could not load customers." });
  }
}
