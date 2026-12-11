-- 005: la política heredada permite a cualquier admin eludir la política AAL2.
-- Conservar la política de biblioteca creada por fase 5 y ajustada por 004.
BEGIN;

DO $$
DECLARE
  v_check text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets WHERE id = 'libros' AND public = false
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'storage.objects'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'libros_storage_no_preparado';
  END IF;

  SELECT with_check INTO v_check
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'libros_superadmin_library_insert'
    AND cmd = 'INSERT' AND permissive = 'PERMISSIVE'
    AND roles = ARRAY['authenticated']::name[];

  IF v_check IS NULL
     OR v_check NOT ILIKE '%es_superadministrador%'
     OR v_check NOT ILIKE '%sesion_es_aal2%'
     OR v_check NOT ILIKE '%portada%'
     OR v_check NOT ILIKE '%pdfs%'
     OR v_check NOT ILIKE '%mimetype%'
     OR v_check NOT ILIKE '%size%' THEN
    RAISE EXCEPTION 'politica_libros_estricta_no_verificada';
  END IF;

  -- Cualquier otra política de INSERT/ALL requiere inspección antes de cambiar
  -- permisos: una política permisiva adicional podría abrir el bucket libros.
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('INSERT', 'ALL')
      AND policyname NOT IN (
        'admin upload libros', 'libros_superadmin_library_insert',
        'audiobooks_admin_insert'
      )
  ) THEN
    RAISE EXCEPTION 'otras_politicas_insert_storage_requieren_revision';
  END IF;
END $$;

DROP POLICY IF EXISTS "admin upload libros" ON storage.objects;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd IN ('INSERT', 'ALL')
      AND policyname NOT IN (
        'libros_superadmin_library_insert', 'audiobooks_admin_insert'
      )
  ) THEN
    RAISE EXCEPTION 'libros_insert_no_restringido';
  END IF;
END $$;

COMMIT;
