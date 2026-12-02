import fs from "node:fs";
import mysql from "mysql2/promise";

const sql = fs.readFileSync(
  "C:/Users/Lenovo/Desktop/ai_voice_receptionist.sql",
  "utf8"
);

const password = process.env.RAILWAY_DB_PASSWORD;

if (!password) {
  throw new Error("RAILWAY_DB_PASSWORD is not set.");
}

const connection = await mysql.createConnection({
  host: "127.0.0.1",
  port: 60785,
  user: "root",
  password,
  database: "railway",
  multipleStatements: true
});

try {
  console.log("Importing database...");
  await connection.query(sql);
  console.log("Database import completed successfully!");
} finally {
  await connection.end();
}
