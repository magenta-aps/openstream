#!/usr/bin/env just --justfile

# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only

set shell := ["bash", "-uc"]

django_container := "openstream"
compose_file := "compose.yaml"

default:
    @just --list

update_fixtures:
    docker exec -i --tty {{django_container}} bash -c "python manage.py dumpdata --indent 2 --exclude auth.permission --exclude contenttypes --exclude app.slideshowplayerapikey > fixtures/app/data.json"


