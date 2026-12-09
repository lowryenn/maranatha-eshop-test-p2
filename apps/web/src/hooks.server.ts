import type { Handle } from '@sveltejs/kit/hooks';

// Reverse proxy /api/* ke API internal (dev: vite proxy; prod: di sini).
// Cookie diteruskan utuh, termasuk httpOnly (admin/member session).
const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:8787';

export const handle: Handle = async ({ event, resolve }) => {
	if (event.url.pathname.startsWith('/api/')) {
		const headers = new Headers(event.request.headers);
		headers.delete('host');
		const res = await fetch(`${API_INTERNAL_URL}${event.url.pathname}${event.url.search}`, {
			method: event.request.method,
			headers,
			body: event.request.method === 'GET' || event.request.method === 'HEAD' ? undefined : await event.request.arrayBuffer(),
			duplex: 'half'
		} as RequestInit);
		const out = new Headers(res.headers);
		out.delete('content-encoding');
		out.delete('content-length');
		out.delete('transfer-encoding');
		return new Response(res.body, { status: res.status, headers: out });
	}
	return resolve(event);
};
