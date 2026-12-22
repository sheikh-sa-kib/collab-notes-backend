import { ShareModal } from '@/components/ShareModal';

interface ModalProps {
  params: Promise<{ slug: string }>;
}

export default async function ShareModalPage({ params }: ModalProps) {
  const { slug } = await params;
  return <ShareModal slug={slug} />;
}
