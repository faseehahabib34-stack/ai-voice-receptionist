
import { Request, Response } from "express";
import pool from "../config/database";

export const getMenu = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const [rows]: any = await pool.query(
      `SELECT id, name, description, category, price, currency, is_available
       FROM menu_items
       WHERE restaurant_id = (
         SELECT id FROM restaurants ORDER BY id ASC LIMIT 1
       )
       AND is_available = TRUE
       ORDER BY category, name`
    );

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows
    });

  } catch (error) {
    console.error("Error fetching menu:", error);

    res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};
