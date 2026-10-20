package com.pos.support;

import java.util.UUID;

/** Tiny helpers for building request bodies in tests. */
public final class Json {

    private Json() {
    }

    public static String token() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
