
import express, { Request, Response } from "express";
import dotenv from "dotenv";
import pool from "./config/database";
import cors from "cors"; 
import restaurantRoutes from "./routes/restaurant.routes";
import menuRoutes from "./routes/menu.routes";
import hoursRoutes from "./routes/hours.routes";
import reservationRoutes from "./routes/reservation.routes";
import callLogsRoutes from "./routes/call-logs.routes";
import dashboardRoutes from "./routes/dashboard.routes";
import path from "path";

dotenv.config();

const app = express();

const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));//In Express, use() is a method used to register middleware

// Restaurant API
app.use("/api/restaurant", restaurantRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/hours", hoursRoutes);
app.use("/api/reservations", reservationRoutes);
app.use("/api/call-logs", callLogsRoutes);
app.use("/api/dashboard", dashboardRoutes);

// Simple dashboard UI served by the same Express backend.
app.use("/dashboard", express.static(path.join(process.cwd(), "dashboard")));
//process.cwd() → Gets the current working directory of your Node.js application.

// Home route
app.get("/", (req: Request, res: Response) => { //req nd res are two objects provided by Express.js that represent the HTTP request and response, respectively.
  res.json({
    message: "AI Voice Receptionist Backend is running!"
  });
});



app.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});