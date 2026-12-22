import { notFound, redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { queryOneOrNone } from '@/lib/db';
import { Editor } from '@/components/Editor';
import type { Role } from '@marginalia/shared';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function DocumentPage({ params }: PageProps) {
  const { slug } = await params;
  const user = await getAuthUser();

  if (!user) {
    redirect(`/sign-in?next=/d/${slug}`);
  }

  // Schema §4.2: Access check with membership join
  // Security Rule 7: Missing membership returns 404, not 403, masking doc existence
  const row = await queryOneOrNone<{
    id: string;
    title: string;
    role: Role;
  }>(
    `SELECT d.id, d.title, m.role
     FROM documents d
     JOIN document_members m ON m.document_id = d.id AND m.user_id = $1
     WHERE d.slug = $2 AND d.deleted_at IS NULL`,
    [user.id, slug]
  );

  if (!row) {
    notFound();
  }

  return (
    <Editor
      docId={row.id}
      slug={slug}
      initialTitle={row.title}
      role={row.role}
      user={user}
    />
  );
}
