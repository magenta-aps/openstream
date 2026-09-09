#!/usr/bin/env just --justfile

# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only

set shell := ["bash", "-uc"]

default:
    @just --list
