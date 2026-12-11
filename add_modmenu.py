import urllib.request, json, os

MODS_DIR = r'D:\MLauncher\Horror\mods'
MC_VERSION = '1.20.2'
LOADER = 'fabric'

def api(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'MLauncher/1.0'})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())

# Check if already installed
if any('modmenu' in f.lower() for f in os.listdir(MODS_DIR)):
    print('Mod Menu already installed')
    exit(0)

versions = api('https://api.modrinth.com/v2/project/modmenu/version')

target = None
for v in versions:
    loaders = [l.lower() for l in v.get('loaders', [])]
    game_vers = v.get('game_versions', [])
    ver_num = v.get('version_number', '')
    if LOADER in loaders and MC_VERSION in game_vers and MC_VERSION in ver_num:
        target = v
        break
if not target:
    for v in versions:
        loaders = [l.lower() for l in v.get('loaders', [])]
        game_vers = v.get('game_versions', [])
        if LOADER in loaders and MC_VERSION in game_vers:
            target = v
            break

if not target:
    print('No compatible version found')
    exit(1)

f = next((x for x in target['files'] if x.get('primary')), target['files'][0])
req = urllib.request.Request(f['url'], headers={'User-Agent': 'MLauncher/1.0'})
with urllib.request.urlopen(req) as r:
    data = r.read()
with open(os.path.join(MODS_DIR, f['filename']), 'wb') as out:
    out.write(data)

print(f"✅ Installed: {f['filename']} ({len(data)//1024} KB)")
print(f"   Version: {target['version_number']}")
