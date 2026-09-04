import jwt


def id_token_from(realm: str) -> str:
    """An id_token shaped like Keycloak's: the issuer names the realm.

    Here rather than in one of the test modules that use it, because three of
    them do — across two apps — and importing a test module for a helper makes
    a rename of that module break tests that have nothing to do with it.
    """
    return jwt.encode(
        {"iss": f"http://keycloak:8080/realms/{realm}", "sub": "abc"},
        "irrelevant-signing-key",
        algorithm="HS256",
    )
