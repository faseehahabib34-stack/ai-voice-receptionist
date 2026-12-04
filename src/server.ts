
import express, { Request, Response } from "express";
import dotenv from "dotenv";
import pool from "./config/database";
import restaurantRoutes from "./routes/restaurant.routes";
import menuRoutes from "./routes/menu.routes";
import hoursRoutes from "./routes/hours.routes";
import reservationRoutes from "./routes/reservation.routes";
import callLogsRoutes from "./routes/call-logs.routes";
import dashboardRoutes from "./routes/dashboard.routes";
import path from "path";
import cors from "cors";
dotenv.config();

const app = express();
app.use(cors());
const PORT = process.env.PORT || 3000;

app.use(express.json({
  verify: (req, res, buf) => {
    (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
  }
}));

// Restaurant API
app.use("/api/restaurant", restaurantRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/hours", hoursRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/call-logs", callLogsRoutes);
app.use("/api/dashboard", dashboardRoutes);

// Simple dashboard UI served by the same Express backend.
app.use("/dashboard", express.static(path.join(process.cwd(), "dashboard")));
// Home route
app.get("/", (req: Request, res: Response) => {
  res.json({
    message: "AI Voice Receptionist Backend is running!"
  });
});

// Health check
app.get("/health", async (req: Request, res: Response) => {
  try {
    await pool.query("SELECT 1");

    res.json({
      status: "OK",
      server: "Running",
      database: "Connected"
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      status: "ERROR",
      server: "Running",
      database: "Disconnected"
    });
  }
});

app.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});