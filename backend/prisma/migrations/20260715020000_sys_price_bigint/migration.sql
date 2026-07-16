-- sys_price (SysPrice) can reach values above the 4-byte INTEGER range
-- (e.g. 15,000,000,000). Widen it to BIGINT so those values import directly.
-- Scan of C_Item.ini + C_ItemMall.ini showed sys_price is the only numeric
-- column that overflows INTEGER; all others stay within range.

ALTER TABLE "items" ALTER COLUMN "sys_price" TYPE BIGINT;
