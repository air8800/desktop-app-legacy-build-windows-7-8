# Build Instructions & Important Notes

## How to Build the App
To build the application and generate the Windows installer, always use the following command:
```bash
npm run dist
```
This command will compile the React app using Vite and then package it using `electron-builder`.

## ⚠️ CRITICAL: The Installer Target (Squirrel)
**DO NOT change the build target to `nsis`.**

The build target in `package.json` under `win.target` MUST ALWAYS remain **`squirrel`**:
```json
"win": {
  "target": [
    {
      "target": "squirrel",
      "arch": ["x64"]
    }
  ]
}
```
**Why?** 
The application relies heavily on the Squirrel framework for seamless background auto-updates. Switching to NSIS (or any other installer) will break the established auto-update flow and cause significant issues for users trying to update their existing installations. Always stick to Squirrel.

## The Installer Logo & "Squirrel Animation" Issue
During installation, you may notice a generic box icon on the `Setup.exe` file or a squirrel animation while the app is installing. 

**Important:** Do NOT try to fix this by adding `"setupIcon": "..."` inside the `"squirrelWindows"` configuration block in `package.json`. 

- **Why it failed before:** `electron-builder` strictly validates the `package.json` schema. The `"squirrelWindows"` configuration block does NOT accept the `setupIcon` property. Adding it will cause a `ValidationError` and the build will completely fail.
- **How the icon is actually applied:** The application icon is applied using the main `"win": { "icon": "build/icons/icon.ico" }` property. `electron-builder` attempts to patch the Squirrel `Setup.exe` using this icon.
- **The Squirrel Animation:** The animated squirrel gif that appears during installation is the default behavior of the Squirrel framework. It is completely normal. (If you ever wish to replace it in the future, you must use the `loadingGif` property inside `"squirrelWindows"` pointing to a custom `.gif` file).

Leave the `"squirrelWindows": {}` object empty in `package.json` to ensure builds complete successfully while maintaining auto-update compatibility.
