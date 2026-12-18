# Detail views and mobile dialog guidelines

For future lists, open substantial record details in a separate, clearly titled view: full-screen on narrow displays and a bounded dialog on larger screens. Keep the list's search, filters, view mode and scroll position on return. Keep primary actions accessible by touch and keyboard. Confirm before discarding unsaved changes, including in subforms; do not imply drafts are saved when they are not.

When a detail view is above an existing modal, use a browser-native modal or equivalent accessible dialog management, prevent background interaction, place focus inside on open, contain focus, support Escape where appropriate, and restore focus to the initiating control on close. Ensure the active dialog is above overlays and its body scrolls independently. Test mobile viewports, keyboard, screen readers and zoom; passing a build is not a visual or accessibility audit. Avoid placing confidential content in a modal unless server-side authorization already permits it.

These are guidelines for future work. Only the synthetic contract detail demo currently uses this specific native dialog; other screens have not been migrated or verified.
