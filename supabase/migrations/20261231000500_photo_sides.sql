-- Fotos de progreso: el perfil se separa en izquierdo y derecho (docs/fotos.md).
-- 'side' pasa a ser el izquierdo: así las fotos ya cargadas y las versiones viejas de la app siguen andando.
alter table public.progress_photos drop constraint progress_photos_pose_check;
alter table public.progress_photos add constraint progress_photos_pose_check check (pose in ('front', 'side', 'side_right', 'back'));
