-- Revoga automaticamente todas as API keys quando um administrador deixa de estar
-- ativo ou perde a role ADMIN. O trigger cobre alteracoes feitas por scripts,
-- manutencao direta e futuros fluxos da aplicacao na mesma transacao do UPDATE.
CREATE OR REPLACE FUNCTION revoke_admin_api_keys_on_owner_access_change()
RETURNS trigger AS $$
BEGIN
  IF (OLD.role = 'ADMIN' AND NEW.role <> 'ADMIN')
     OR (OLD.status = 'active' AND NEW.status <> 'active') THEN
    UPDATE admin_api_keys
       SET revoked_at = CURRENT_TIMESTAMP,
           revoked_reason = CASE
             WHEN NEW.role <> 'ADMIN' THEN 'owner_role_revoked'
             ELSE 'owner_status_revoked'
           END
     WHERE user_id = NEW.id
       AND revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS users_revoke_admin_api_keys ON users;
CREATE TRIGGER users_revoke_admin_api_keys
AFTER UPDATE OF role, status ON users
FOR EACH ROW
EXECUTE FUNCTION revoke_admin_api_keys_on_owner_access_change();
