-- AlterTable
ALTER TABLE `posts` ALTER COLUMN `author_name` DROP DEFAULT,
    ALTER COLUMN `image_path` DROP DEFAULT,
    MODIFY `featured_until` DATETIME(3) NULL,
    ALTER COLUMN `updated_at` DROP DEFAULT;

-- CreateTable
CREATE TABLE `sessions` (
    `id` VARCHAR(128) NOT NULL,
    `data` TEXT NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `sessions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `contacts_created_at_idx` ON `contacts`(`created_at` DESC);

-- CreateIndex
CREATE INDEX `posts_created_at_idx` ON `posts`(`created_at` DESC);

-- CreateIndex
CREATE INDEX `posts_featured_featured_until_idx` ON `posts`(`featured`, `featured_until`);

-- CreateIndex
CREATE INDEX `posts_location_idx` ON `posts`(`location`);

-- RenameIndex
ALTER TABLE `post_tags` RENAME INDEX `post_tags_tag_id_idx` TO `post_tags_tag_id_fkey`;

-- RenameIndex
ALTER TABLE `tags` RENAME INDEX `tags_name_key` TO `name`;

-- RenameIndex
ALTER TABLE `tags` RENAME INDEX `tags_slug_key` TO `slug`;

