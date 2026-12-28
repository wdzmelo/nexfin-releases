-- Bloqueio apenas por PIN: remove a chave de recuperação.
alter table local_credentials drop column recovery_hash;
