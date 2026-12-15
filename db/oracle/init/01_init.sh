#!/bin/bash
# Inicializa el esquema TU_RECORRIDO dentro de FREEPDB1.
# gvenzl/oracle-free ejecuta este .sh (source) después de crear APP_USER.
INIT_PDB="${ORACLE_DATABASE:-FREEPDB1}"
for f in /opt/oracle/scripts-init/*.sql; do
  echo "CONTAINER: ejecutando $(basename "$f") como ${APP_USER} en ${INIT_PDB} ..."
  sqlplus -s "${APP_USER}/${APP_USER_PASSWORD}@//localhost:1521/${INIT_PDB}" @"$f" || {
    echo "CONTAINER: ERROR al ejecutar $(basename "$f")"
    exit 1
  }
done
echo "CONTAINER: esquema TU_RECORRIDO listo."
