CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  email VARCHAR(190) NOT NULL UNIQUE,
  display_name VARCHAR(80) NOT NULL,
  password_hash VARCHAR(180) NOT NULL,
  role ENUM('employee','admin') NOT NULL DEFAULT 'employee'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rooms (
  id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL UNIQUE,
  location VARCHAR(100) NOT NULL,
  capacity SMALLINT UNSIGNED NOT NULL,
  amenities JSON NOT NULL,
  image_object_key VARCHAR(160),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (capacity BETWEEN 1 AND 500)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bookings (
  id INT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  room_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL,
  start_time DATETIME NOT NULL COMMENT 'UTC',
  end_time DATETIME NOT NULL COMMENT 'UTC',
  status ENUM('confirmed','cancelled') NOT NULL DEFAULT 'confirmed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at DATETIME NULL,
  CHECK (end_time > start_time),
  FOREIGN KEY(room_id) REFERENCES rooms(id),
  FOREIGN KEY(user_id) REFERENCES users(id),
  INDEX overlap_check(room_id, status, start_time, end_time),
  INDEX employee_calendar(user_id, start_time)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash BINARY(32) PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX expiry(expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS login_limits (
  source_hash BINARY(32) PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL,
  reset_at DATETIME NOT NULL,
  INDEX expiry(reset_at)
) ENGINE=InnoDB;
