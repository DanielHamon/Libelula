# Permisos de carga en el bucket `libros`

La migración `202612030001_storage_libros_remove_legacy_admin_insert.sql` retira
únicamente la política heredada `admin upload libros`. Esta permitía a cualquier
perfil `admin` insertar objetos sin MFA AAL2 ni las restricciones de la política
`libros_superadmin_library_insert`. PostgreSQL combina las políticas permisivas
de INSERT mediante OR; por ello la política heredada anulaba en la práctica
esas restricciones.

La migración 004 se conserva. La 005 exige que existan el bucket privado, RLS y
la política estricta, y se detiene si detecta otras políticas INSERT/ALL de
Storage no revisadas. No cambia políticas SELECT, DELETE ni `audiobooks`.
Staging ya carecía de la política heredada: allí la 005 verificó el estado y
quedó registrada en `supabase_migrations.schema_migrations`.

## Resultados de la preparación (2026-12-03)

- Réplica local: se aplicaron 004 y 005 en orden. INSERT directo con estudiante,
  docente, administrador normal y superadministrador AAL1 fue denegado. El
  superadministrador AAL2 cargó PDF y PNG de prueba; ambos se eliminaron.
  Carpetas, extensión y MIME inválidos, portada de más de 5 MiB y PDF de más
  de 50 MiB fueron denegados.
- Staging: 005 aplicada y registrada; permanecen como únicas políticas INSERT
  `libros_superadmin_library_insert` y `audiobooks_admin_insert`. Las cuentas
  ficticias de estudiante, administrador normal y superadministrador AAL1
  recibieron denegación al intentar INSERT directo. El administrador pudo
  listar los PDF existentes y el estudiante autorizado pudo firmar su PDF y
  un MP3 de `audiobooks`.
- Pendiente en Staging: no hay cuenta docente ficticia y la sesión AAL2 del
  superadministrador requiere intervención de su titular. Las pruebas de carga
  positiva, invalidaciones y límites en Staging aún no deben darse por hechas.

La interfaz administrativa solo muestra la carga cuando la sesión del
superadministrador alcanza AAL2. La decisión de seguridad permanece en RLS.
Los administradores normales conservan la solicitud de creación y edición de
libros; la carga física a Storage y la aprobación del registro son operaciones
independientes.

## Verificación antes de Production

- Confirmar la identidad del proyecto y comparar todas las políticas INSERT/ALL
  de `storage.objects`. La 005 se detiene ante una política adicional no
  revisada.
- Respaldar base de datos y objetos de Storage; aplicar primero 004 y luego 005,
  registrando cada versión solo después de verificarla.
- Repetir con cuentas de prueba las denegaciones para estudiante, docente,
  administrador normal y superadministrador AAL1; probar la carga válida e
  inválida como superadministrador AAL2 mediante la API de Storage.
- Comprobar los límites de 5 MiB para portadas y 50 MiB para PDF, además de la
  lectura de libros y narraciones. Las comprobaciones del navegador no prueban
  por sí solas la política de Storage.

## Tarea independiente: referencias heredadas de portadas

En Production se detectaron cuatro `portada_url` que son nombres sin carpeta y
no corresponden a objetos del bucket `libros`, y una referencia a ruta local.
La migración 005 no altera esos registros ni mueve archivos. Antes de repararlos
hay que identificar sus fuentes y decidir la ruta correcta de cada portada.
