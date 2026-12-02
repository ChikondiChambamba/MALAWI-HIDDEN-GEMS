CREATE TABLE IF NOT EXISTS post_images (
  id INT NOT NULL AUTO_INCREMENT,
  post_id INT NOT NULL,
  image_path VARCHAR(500) NOT NULL,
  image_public_id VARCHAR(255) NULL,
  position INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  INDEX post_images_post_id_position_idx(post_id, position),
  CONSTRAINT post_images_post_id_fkey
    FOREIGN KEY (post_id) REFERENCES posts(id)
    ON DELETE CASCADE ON UPDATE CASCADE
);
