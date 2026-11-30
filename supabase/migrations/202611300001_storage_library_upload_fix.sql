-- Storage comprueba INSERT antes de recibir el archivo y vuelve a comprobarlo
-- con el tamaño real al terminar. En la primera comprobación metadata.size
-- todavía no existe. Conservar el límite exacto en la segunda comprobación.
BEGIN;

DROP POLICY IF EXISTS libros_superadmin_library_insert ON storage.objects;
CREATE POLICY libros_superadmin_library_insert
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'libros'
  AND public.es_superadministrador()
  AND public.sesion_es_aal2()
  AND (storage.foldername(name))[1] IN ('portada', 'pdfs')
  AND array_length(storage.foldername(name), 1) = 1
  AND length(storage.filename(name)) BETWEEN 1 AND 180
  AND storage.filename(name) NOT LIKE '.%'
  AND CASE
    WHEN (storage.foldername(name))[1] = 'portada' THEN
      lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp')
      AND lower(COALESCE(metadata ->> 'mimetype', '')) IN
        ('image/jpeg', 'image/png', 'image/webp')
      AND (metadata ->> 'size' IS NULL
        OR (metadata ->> 'size')::bigint BETWEEN 1 AND 5242880)
    WHEN (storage.foldername(name))[1] = 'pdfs' THEN
      lower(storage.extension(name)) = 'pdf'
      AND lower(COALESCE(metadata ->> 'mimetype', '')) = 'application/pdf'
      AND (metadata ->> 'size' IS NULL
        OR (metadata ->> 'size')::bigint BETWEEN 1 AND 52428800)
    ELSE false
  END
);

COMMIT;
