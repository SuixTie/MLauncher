import os, json

CONFIG_DIR = r'D:\MLauncher\Horror\config'
os.makedirs(CONFIG_DIR, exist_ok=True)

config = {
    "modmenu.countChildren": False,
    "modmenu.countLibraries": False,
    "modmenu.countHiddenMods": False
}

path = os.path.join(CONFIG_DIR, 'modmenu.json')
with open(path, 'w') as f:
    json.dump(config, f, indent=2)

print(f'✅ Created: {path}')
print(json.dumps(config, indent=2))
