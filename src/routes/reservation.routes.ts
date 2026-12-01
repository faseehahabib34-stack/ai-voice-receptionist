import { Router } from "express";

import {
  checkAvailability,
  createReservation
} from "../controllers/reservation.controller";

// Initialize router
const router = Router();

// Define routes
router.get("/availability", checkAvailability);
router.post("/", createReservation);

export default router;