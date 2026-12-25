-- Run once with the database administrator. Provision the two named principals separately.
CREATE DATABASE IF NOT EXISTS roomly CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT CREATE, REFERENCES, INDEX, SELECT, INSERT, UPDATE, DELETE ON roomly.* TO 'roomly_setup'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON roomly.* TO 'roomly_app'@'%';
