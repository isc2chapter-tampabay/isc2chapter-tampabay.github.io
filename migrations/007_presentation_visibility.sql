-- Linked resources inherit event privacy until detached; standalone resources retain this flag.
ALTER TABLE presentations ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1));
