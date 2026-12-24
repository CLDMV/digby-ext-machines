# `machines` extension

> Machines — built on @cldmv/rummage.

| | |
|---|---|
| **id** | `machines` |
| **node half** | `src/api/machines/` → `ext.<app>.machines.*` |
| **renderer half** | `src/view/machines/` (composed; folder presence opts in) |
| **required** | no |
| **activation** | `onStartup` |
| **soft deps** | — |

## What it does

TODO: describe the user-facing behaviour and where it shows up in the shell.

## The sectional layout

Both halves are slothlet trees mounted at `ext.<app>.machines` — the node tree on the
ext-host, the view tree on the renderer's composed instance. Sibling leaves reach each other
through `self`; other extensions reach you through `self.ext.<app>.<slug>.*` (permission-
gated); shared non-leaf code lives in `src/lib/` (directly importable, shared across
instances). Remember the EXTENT RULE: `self`/scoped bindings only dereference inside a call
that entered through the composed api — capture what a stored closure needs during
`activate()`/your render (`context.own` is your own composed node, handed to you).

## Public API

What `context.extensions.get("machines")` returns. Document each method.

## Commands

`manifest.contributes.commands` — list each id + what it does.

## Contributes

Views (with target slots), settings, action types, source types.

## Settings

`manifest.settings` — id, type, default, what it controls.

## Notes / gotchas

Anything non-obvious.

## Names

Every device gets its name at once. Nothing has to be confirmed.

### Where a name comes from

The first one that exists is used:

1. a name typed in Digby;
2. the name given in the router's page or in Tailscale's;
3. the name the device reports about itself.

A name is made safe first: lower case, no accents, hyphens instead of everything else. "Anna's Büro-Drucker" becomes `annas-buro-drucker`. A device can't call itself `wpad`, `router`, `dns`, `mail` or another name that would draw other devices' traffic; only a typed name can be one of these. A typed name is never changed quietly: if it isn't safe, the nearest safe one is suggested.

A name that a device only reports is a start: once it has one, it keeps it, whatever it calls itself later. A typed or given name replaces it. A given name that is removed again stays. A typed name that is removed gives way to the given or reported one. Extra names can be typed for a device; they count like typed names.

### Two devices with one name

A typed name beats a given one, and a given one beats a reported one. Otherwise the device that has the name keeps it, and the other one gets `nas-2`, or the next free number. A name stays reserved as long as Digby knows its device, also while the device is away.

### One device in the home network and in Tailscale

The two become one device by themselves when the names match, each has no other candidate, the Tailscale device isn't shared, and Tailscale saw it under the address it has at home. The joined device has the name without a number. Devices that a person has both named are only asked about. Without the address the page asks "Same device?", and meanwhile the second one has a numbered name.

### Hidden devices and "Same device?"

A device set to "No name" isn't answered at all, extra names included. A new device with the same name waits until the question "Same device?" about the two is answered, because it may be the hidden one with a new address. This is the only case in which a device waits.

A question that stands beside a device with a name, such as two phones called `iphone`, holds nothing back. If the one that was there first is set to "No name" while the question is open, the newer one is held back too, until the question is answered or the first one is shown again. If both turned up at the same time, this holds for either. Setting only the newer one to "No name" leaves the older one as it is.

A device that changes its hardware address and its name together can't be recognised.

### Which addresses are answered

A network can give names or not. In a network without names, and for a device the router marks as a guest, the name isn't answered but stays reserved. If Digby can't tell which network an address is in, an answer that was there stays and no new one appears. An address that now belongs to another device goes at once. A device that is away keeps its answer for the set number of days.
