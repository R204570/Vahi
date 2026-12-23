-- Assets are numbered FA-0001 onwards by the same race-free counter as parties
-- and items. The counter lists what it may number, so assets have to be named.
ALTER TABLE masters.code_sequences DROP CONSTRAINT code_sequences_entity_check;
ALTER TABLE masters.code_sequences ADD CONSTRAINT code_sequences_entity_check
  CHECK (entity IN ('party', 'item', 'godown', 'cost_centre', 'asset'));
