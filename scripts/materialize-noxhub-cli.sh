#!/usr/bin/env bash

set -euo pipefail

source_root="${1:?trusted NoxHub CLI source root is required}"
destination="${2:?NoxHub CLI destination is required}"
github_output="${3:-}"
cli_label=NoxHub
cli_package=noxhub
expected_version=0.23.3
expected_lock_sha256="d5777c921323d324624e6cd78bf5ef3d343454c91629a222b29fcee793d2cace"
expected_integrity="sha512-VwM6FQrZVarFRDiEqG42npUeyCu/iLhPnpO+b7kKIGRXv+TA6Lb8pboHnIgT6cmjFEnW3j/pTbshWeDQMQ7QWQ=="
additional_bin=""
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/materialize-pinned-cli.sh"
