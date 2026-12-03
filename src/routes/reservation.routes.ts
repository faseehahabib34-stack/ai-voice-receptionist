
import { Router } from "express";

import {
  checkAvailability,
  createReservation,
  modifyReservation,
  cancelReservation
} from "../controllers/reservation.controller";

// Initialize router
const router = Router();

// Check reservation availability
router.get("/availability", checkAvailability);

// Create new reservation
router.post("/", createReservation);

// Modify existing reservation
router.patch("/:id", modifyReservation);

// Cancel existing reservation
router.patch("/:id/cancel", cancelReservation);

export default router;
