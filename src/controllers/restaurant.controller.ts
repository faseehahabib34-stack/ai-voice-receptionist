
import { Request, Response } from "express";
import pool from "../config/database";
//This imports your MySQL connection pool.
export const getRestaurant = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const [rows]: any = await pool.query(
      "SELECT id, name, address, phone, email, timezone, total_capacity, reservation_duration_minutes FROM restaurants ORDER BY id ASC LIMIT 1"
    );

    if (rows.length === 0) {
      res.status(404).json({
        success: false,
        message: "Restaurant not found"
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: rows[0]
    });

  } catch (error) {
    console.error("Error fetching restaurant:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};
