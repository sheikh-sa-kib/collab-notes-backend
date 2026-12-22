import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getAuthUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { colorForSeed } from '@marginalia/shared';
import { NewNoteButton } from '@/components/NewNoteButton';
import { formatDistanceToNow } from 'date-fns';

interface DocRow {
  id: string;
  slug: string;
  title: string;
  snippet: string | null;
  updated_at: Date;
  role: string;
  members: Array<{ id: string; name: string; seed: number }>;
}

export default async function DocumentListPage() {
  const user = await getAuthUser();

  if (!user) {
    redirect('/sign-in');
  }

  const rows = await query<DocRow>(
    `SELECT d.id, d.slug, d.title, left(d.plain_text, 140) AS snippet, d.updated_at, m.role,
            COALESCE(
              (SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'seed', u.color_seed))
               FROM document_members dm
               JOIN users u ON u.id = dm.user_id
               WHERE dm.document_id = d.id),
              '[]'::json
            ) as members
     FROM documents d
     JOIN document_members m ON m.document_id = d.id AND m.user_id = $1
     WHERE d.deleted_at IS NULL
     ORDER BY d.updated_at DESC
     LIMIT 50`,
    [user.id]
  );

  return (
    <div className="w-full max-w-[1040px] mx-auto px-6 py-12 flex-1">
      {/* Index Header */}
      <div className="flex items-center justify-between pb-6 mb-2 border-b border-[#E3E5EA]">
        <div>
          <h1 className="font-serif text-2xl font-semibold text-[#14161A] tracking-tight">
            Your notes
          </h1>
          <p className="text-xs text-[#8A9099] mt-0.5">
            {rows.length} {rows.length === 1 ? 'manuscript' : 'manuscripts'}
          </p>
        </div>
        <NewNoteButton />
      </div>

      {/* Document List — Manuscript Index Rows per Design §8 */}
      {rows.length === 0 ? (
        <div className="py-24 text-center">
          <p className="font-serif italic text-lg text-[#8A9099] mb-4">
            No notes yet. Start writing your first manuscript.
          </p>
          <NewNoteButton />
        </div>
      ) : (
        <div className="divide-y divide-[#E3E5EA]">
          {rows.map((doc) => {
            const timeAgo = formatDistanceToNow(new Date(doc.updated_at), { addSuffix: true });
            const preview = doc.snippet || 'Empty note…';
            const otherMembers = doc.members.filter((m) => m.id !== user.id);

            return (
              <Link
                key={doc.id}
                href={`/d/${doc.slug}`}
                className="group flex flex-col sm:flex-row sm:items-baseline justify-between py-4 px-2 -mx-2 rounded-[4px] hover:bg-[#F4F5F7]/60 transition-colors"
              >
                {/* Left: Title & Snippet */}
                <div className="min-w-0 pr-4 flex-1">
                  <h2 className="font-serif text-lg font-medium text-[#14161A] group-hover:text-[#2C4BD8] transition-colors truncate">
                    {doc.title || 'Untitled'}
                  </h2>
                  <p className="text-[0.9375rem] text-[#4A4F58] truncate font-serif italic mt-0.5 max-w-[68ch]">
                    {preview}
                  </p>
                </div>

                {/* Right: Members Avatars & Time */}
                <div className="flex items-center gap-4 shrink-0 mt-2 sm:mt-0 text-xs text-[#8A9099]">
                  {/* Member Ticks */}
                  {otherMembers.length > 0 && (
                    <div className="flex items-center -space-x-1.5">
                      {otherMembers.slice(0, 3).map((m) => {
                        const color = colorForSeed(m.seed);
                        return (
                          <div
                            key={m.id}
                            title={m.name}
                            style={{ backgroundColor: color }}
                            className="w-4 h-4 rounded-full text-white text-[9px] font-medium flex items-center justify-center ring-2 ring-white"
                          >
                            {(m.name || 'U').charAt(0).toUpperCase()}
                          </div>
                        );
                      })}
                      {otherMembers.length > 3 && (
                        <div className="w-4 h-4 rounded-full bg-[#E3E5EA] text-[#4A4F58] text-[8px] font-bold flex items-center justify-center ring-2 ring-white">
                          +{otherMembers.length - 3}
                        </div>
                      )}
                    </div>
                  )}

                  <span className="capitalize px-1.5 py-0.5 rounded-[4px] bg-[#F4F5F7] text-[11px] text-[#4A4F58] font-mono">
                    {doc.role}
                  </span>

                  <span className="whitespace-nowrap font-sans">{timeAgo}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
