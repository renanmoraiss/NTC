import { type NextRequest, NextResponse } from 'next/server';
import { isLocalAdminRequest } from './environment.mts';

export function proxy(request: NextRequest) {
  const allowed = isLocalAdminRequest(request.method, request.headers);
  const response = allowed ? NextResponse.next() : new NextResponse('Forbidden', { status: 403 });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return response;
}
