import { NextResponse } from 'next/server';
import { isLocalAdminRequest } from './environment.mjs';

export function proxy(request) {
  const allowed = isLocalAdminRequest(request.method, request.headers);
  const response = allowed
    ? NextResponse.next()
    : new NextResponse('Forbidden', { status: 403 });
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return response;
}
