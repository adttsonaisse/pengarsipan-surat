import type { NextRequest } from 'next/server';
import { serveFileAsset } from '@/lib/upload/file-route-helpers';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  return serveFileAsset(id, 'attachment');
}
