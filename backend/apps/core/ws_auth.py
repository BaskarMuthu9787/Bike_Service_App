"""JWT sign-in for WebSockets.

Browsers cannot send an Authorization header with a WebSocket, so the client offers two
subprotocols: "jwt" and the access token. That keeps the token out of URLs and access logs.
"""

from channels.db import database_sync_to_async
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken

SUBPROTOCOL = "jwt"


@database_sync_to_async
def _user_for_token(token: str):
    auth = JWTAuthentication()
    try:
        return auth.get_user(auth.get_validated_token(token))
    except (InvalidToken, AuthenticationFailed):
        return AnonymousUser()


class JWTAuthMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        offered = scope.get("subprotocols") or []
        user = AnonymousUser()
        if len(offered) == 2 and offered[0] == SUBPROTOCOL:
            user = await _user_for_token(offered[1])
        return await self.app({**scope, "user": user}, receive, send)
