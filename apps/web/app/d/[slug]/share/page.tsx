import { ShareModal } from '@/components/ShareModal';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function StandaloneSharePage({ params }: PageProps) {
  const { slug } = await params;
  return <ShareModal slug={slug} />;
}
