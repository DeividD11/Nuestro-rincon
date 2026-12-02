# Instantánea y reconstrucción del esquema remoto

El proyecto `tiqbmuubpbmxqvtkcdhq` ya existe y tiene historial, datos y funciones desplegadas. No trates sus migraciones como si fueran una base vacía.

## Exportar el esquema actual (sin datos)

Con Supabase CLI v3 y una URL PostgreSQL privada del proyecto, desde un entorno seguro:

```bash
supabase db dump --remote="$NR_SCHEMA_SOURCE_DATABASE_URL" --schema public --file supabase/schema/remote-public.sql
```

El dump estándar exporta el esquema, no los datos ni los roles personalizados, y excluye esquemas administrados por Supabase y extensiones. Revisa el resultado y las ACL/default privileges antes de restaurarlo en un proyecto nuevo. No uses un dump de esquema como copia de datos.

## Generar archivos declarativos (alternativa)

Este comando requiere **Supabase CLI v3**. En v3, `pg-delta` está habilitado por defecto para la generación declarativa; la configuración incluida no desactiva `[experimental.pgdelta]`, por lo que no hace falta añadir `--experimental`. Supabase CLI v3 permite seleccionar el destino como `--remote=<ref|branch|url>`; aquí se utiliza una URL PostgreSQL privada suministrada por variable de entorno para no guardar credenciales en el repositorio ni escribirlas literalmente en el historial de shell. Si otro checkout configura explícitamente `[experimental.pgdelta] enabled = false`, CLI v3 requiere añadir `--experimental` para ejecutar esta generación; de lo contrario, deja la opción deshabilitada y no añadas el flag sin necesidad.

```bash
: "${NR_SCHEMA_SOURCE_DATABASE_URL:?Define la URL PostgreSQL privada en el entorno seguro}"
supabase db schema declarative generate --remote="$NR_SCHEMA_SOURCE_DATABASE_URL" --schema public --output-dir supabase/schema/declarative
```

Como alternativa, vincula previamente el proyecto con `supabase link "$SUPABASE_PROJECT_REF"` y ejecuta el comando con `--remote` sin valor; en CLI v3 ese modo usa el proyecto vinculado. Si proporcionas una URL con `--remote`, codifica los caracteres reservados según RFC 3986 y utiliza una cadena de conexión obtenida en un entorno seguro. No ejecutes operaciones de sincronización o escritura sobre producción como parte de este procedimiento de exportación.

La generación declarativa permite obtener una representación actual del esquema, pero no reconstruye los pasos históricos que llevaron a ese estado ni sincroniza automáticamente cambios a producción. Revisa [`docs/DB_REBUILD.md`](../../docs/DB_REBUILD.md) antes de restaurar o sincronizar y compara siempre el resultado con el baseline remoto.

Referencia de comandos: [Supabase CLI v3 — `db dump`](https://supabase.com/docs/reference/cli/supabase-db-remote), [`db schema declarative generate`](https://supabase.com/docs/reference/cli/supabase-db-schema-declarative-generate) y [migración a Supabase CLI v3](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3).

No ejecutes `supabase db push --remote`, `supabase db reset --remote` ni una restauración sobre producción como parte de una auditoría.
