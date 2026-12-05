
import { Request, Response } from "express";
import pool from "../config/database";

export const handleCallLog = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const message = req.body?.message;

    // Only process completed call reports
    if (message?.type !== "end-of-call-report") {
      res.status(200).json({
        success: true,
        message: "Event ignored"
      });
      return;
    }

    const callId = message.call?.id;

    if (!callId) {
      res.status(400).json({
        success: false,
        message: "Call ID is missing"
      });
      return;
    }

    const callerPhone = message.customer?.number || null;

    const startedAt = message.startedAt
      ? new Date(message.startedAt)
      : null;

    const endedAt = message.endedAt
      ? new Date(message.endedAt)
      : null;

    const durationSeconds =
      startedAt && endedAt
        ? Math.max(
            0,
            Math.floor(
              (endedAt.getTime() - startedAt.getTime()) / 1000
            )
          )
        : 0;

    const callStatus = message.endedReason || "unknown";

    const transcript = message.artifact?.transcript || null;

    // Extract the Vapi-generated summary
    const summary =
      message.analysis?.summary ??
      message.artifact?.analysis?.summary ??
      null;

    console.log("Extracted Vapi summary:", summary);

    // Get the restaurant ID for our single-restaurant demo
    const [restaurantRows]: any = await pool.query(
      "SELECT id FROM restaurants ORDER BY id ASC LIMIT 1"
    );

    if (restaurantRows.length === 0) {
      res.status(400).json({
        success: false,
        message: "No restaurant found"
      });
      return;
    }

    const restaurantId = restaurantRows[0].id;

    // Save the call report in MySQL
    await pool.query(
      `INSERT INTO call_logs
       (
         restaurant_id,
         vapi_call_id,
         caller_phone,
         call_status,
         duration_seconds,
         transcript,
         summary,
         started_at,
         ended_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         caller_phone = VALUES(caller_phone),
         call_status = VALUES(call_status),
         duration_seconds = VALUES(duration_seconds),
         transcript = VALUES(transcript),
         summary = VALUES(summary),
         started_at = VALUES(started_at),
         ended_at = VALUES(ended_at)`,
      [
        restaurantId,
        callId,
        callerPhone,
        callStatus,
        durationSeconds,
        transcript,
        summary,
        startedAt,
        endedAt
      ]
    );

    res.status(200).json({
      success: true,
      message: "Call log saved successfully"
    });

  } catch (error) {
    console.error("Error saving call log:", error);

    res.status(500).json({
      success: false,
      message: "Failed to save call log"
    });
  }
};
