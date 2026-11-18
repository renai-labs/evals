# apps/web/src/components/settings/CustomModelEditor.tsx

This note comes from main before 2026-11-09. "Lines changed later" means that the commented lines changed after the comment, not that a bug was fixed.

Past fixes, newest first:
- 2026-09-24. Appearance classes use theme tokens and scale values.

Past bot comments:
- Lines changed later. Medium. Copying a built-in model and saving it can change the custom model’s initial selection: `handleStartFrom` uses `descriptorsFromCapabilities`, which treats both `isDefault` and the distinct `currentValue` as editor defaults, and saving then derives `currentValue` from the first marked option. Reply: Copying now picks one default, preferring a retained currentValue over isDefault.
