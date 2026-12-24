-- Old tokens had unlimited write access. Reissue them with explicit permissions.
ALTER TABLE mcp_tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'read' CHECK (scope IN ('read','write'));
ALTER TABLE mcp_tokens ADD COLUMN sensitive INTEGER NOT NULL DEFAULT 0 CHECK (sensitive IN (0,1));
ALTER TABLE mcp_tokens ADD COLUMN expires INTEGER NOT NULL DEFAULT 0;
