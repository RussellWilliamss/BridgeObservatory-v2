# Third-party provenance

## Runtime dependencies from ExodusMovement

| Package | Pinned version | Repository | License | Actual use |
| --- | --- | --- | --- | --- |
| @exodus/fetch | 1.7.5 | https://github.com/ExodusMovement/fetch | MIT | Default transport for both providers, including queued live diagnostics |
| xpub-converter | 1.0.3 | https://github.com/ExodusMovement/xpub-converter | MIT | Bitcoin extended public key format round-trip checks and network grouping |

Packages are installed from npm, with exact versions and transitive integrity
hashes recorded in `package-lock.json`. Original licenses are included by the
packages under `node_modules`. Source files were not copied or relicensed.
The upstream xpub-converter credits Jameson Lopp and Exodus Movement, Inc.

## Architectural reference

https://github.com/ExodusMovement/shapeshift.io

This archived exchange adapter was reviewed for its separation of coin catalogs,
market information and status methods. No code or legacy endpoints from it are
included. The current provider implementation uses SWFT/Bridgers contracts.

## Excluded candidate

`@exodus/bintoken` 0.1.2 was inspected but is marked `UNLICENSED` in npm metadata.
It is not installed, copied or used in this project.

## User-provided integration reference

The supplied Bridgers adapter informed endpoint names, payload fields, sourceFlag
handling and response codes. Its external internal-project dependencies were not
copied. Transaction creation and approval flows are not part of this workspace.

This is an independent integration prototype. Repository references and dependency
use do not imply endorsement or production certification by Exodus or SWFT.
