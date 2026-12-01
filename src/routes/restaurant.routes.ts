
import { Router } from "express";
import { getRestaurant } from "../controllers/restaurant.controller";

const router = Router();

router.get("/", getRestaurant);

export default router;
