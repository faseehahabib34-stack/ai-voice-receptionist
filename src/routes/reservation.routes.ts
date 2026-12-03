
import { Router } from "express";

import {
  checkAvailability,
  createReservation,
  modifyReservation,
  cancelReservation
} from "../controllers/reservation.controller";

const router = Router();

// Check reservation availability
router.get("/availability", checkAvailability);

// Create new reservation
router.post("/", createReservation);

// Modify reservation using original booking details
router.patch("/modify", modifyReservation);

// Cancel reservation using original booking details
router.patch("/cancel", cancelReservation);

export default router;
