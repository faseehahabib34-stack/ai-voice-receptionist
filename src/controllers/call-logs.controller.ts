
import { Request, Response } from "express";
import pool from "../config/database";
import crypto from "crypto";
export const handleCallLog = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
const timestamp = req.header("x-timestamp") || "";
const signature = req.header("x-signature") || "";
const secret = process.env.VAPI_WEBHOOK_SECRET;

if (!rawBody || !timestamp || !signature || !secret) {
  res.status(401).json({ success: false, message: "Invalid webhook request" });
  return;
}

const timestampNumber = Number(timestamp);

if (
  !Number.isFinite(timestampNumber) ||
  Math.abs(Date.now() - timestampNumber) > 5 * 60 * 1000
) {
  res.status(401).json({ success: false, message: "Expired webhook request" });
  return;
}

const expectedSignature = crypto
  .createHmac("sha256", secret)
  .update(`${timestamp}.${rawBody.toString("utf8")}`)
  .digest("hex");

const received = Buffer.from(signature);
const expected = Buffer.from(expectedSignature);

if (
  received.length !== expected.length ||
  !crypto.timingSafeEqual(received, expected)
) {
  res.status(401).json({ success: false, message: "Invalid signature" });
  return;
}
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

    const summary = message.analysis?.summary || null;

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
