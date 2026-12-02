
import { Request, Response } from "express";
import pool from "../config/database";

export const getOpeningHours = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const [rows]: any = await pool.query(
      `SELECT
        day_of_week,
        open_time,
        close_time,
        is_closed
       FROM restaurant_hours
       WHERE restaurant_id = (
         SELECT id FROM restaurants ORDER BY id ASC LIMIT 1
       )
       ORDER BY day_of_week ASC`
    );

    res.status(200).json({
      success: true,
      count: rows.length,//Number of records returned.
      data: rows//Actual opening-hours records.
    });

  } catch (error) {
    console.error("Error fetching opening hours:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};
