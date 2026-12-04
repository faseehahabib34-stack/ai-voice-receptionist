import { Router } from "express";
import {
  getDashboardOverview,
  getDashboardCalls,
  getDashboardReservations,
  getDashboardCustomers
} from "../controllers/dashboard.controller";

const router = Router();

router.get("/overview", getDashboardOverview);
router.get("/calls", getDashboardCalls);
router.get("/reservations", getDashboardReservations);
router.get("/customers", getDashboardCustomers);

export default router;
