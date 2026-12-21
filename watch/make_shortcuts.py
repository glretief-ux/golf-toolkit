"""Writes the three Apple Watch shortcuts as unsigned files. A GitHub Mac signs them (see .github/workflows/shortcuts.yml)."""
import plistlib, sys, os, uuid
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
uid = lambda n: str(uuid.uuid5(uuid.NAMESPACE_URL, 'golf-toolkit/' + n)).upper()
ref = lambda name, label: {'Type': 'ActionOutput', 'OutputUUID': uid(name), 'OutputName': label}
one = lambda name, label: {'Value': ref(name, label), 'WFSerializationType': 'WFTextTokenAttachment'}
def text(*parts):
    s, at = '', {}
    for p in parts:
        if isinstance(p, str): s += p
        else: at['{%d, 1}' % len(s)] = p; s += '\ufffc'
    return {'Value': {'string': s, 'attachmentsByRange': at}, 'WFSerializationType': 'WFTextTokenString'}
act = lambda kind, **p: {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + kind, 'WFWorkflowActionParameters': p}

def shortcut(name, path, colour, glyph, ask=None):
    a = [act('gettext', UUID=uid(name + 'link'), WFTextActionText='')]
    if ask: a.append(act('ask', UUID=uid(name + 'ask'), WFAskActionPrompt=ask, WFInputType='Number', WFAskActionAllowsDecimalNumbers=False, WFAskActionAllowsNegativeNumbers=False))
    a.append(act('getcurrentlocation', UUID=uid(name + 'loc')))
    for p in ('Latitude', 'Longitude'):
        a.append(act('properties.locations', UUID=uid(name + p), WFContentItemPropertyName=p, WFInput=one(name + 'loc', 'Current Location')))
    url = [ref(name + 'link', 'Text'), '/' + path + '?lat=', ref(name + 'Latitude', 'Latitude'), '&lon=', ref(name + 'Longitude', 'Longitude')]
    if ask: url += ['&n=', ref(name + 'ask', 'Provided Input')]
    a.append(act('downloadurl', UUID=uid(name + 'get'), WFURL=text(*url), WFHTTPMethod='GET'))
    a.append(act('speaktext', WFText=text(ref(name + 'get', 'Contents of URL')), WFSpeakTextWait=False))
    a.append(act('showresult', Text=text(ref(name + 'get', 'Contents of URL'))))
    w = {'WFWorkflowClientVersion': '2607.0.2', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
         'WFWorkflowIcon': {'WFWorkflowIconStartColor': colour, 'WFWorkflowIconGlyphNumber': glyph},
         'WFWorkflowTypes': ['Watch', 'WatchKit'], 'WFWorkflowInputContentItemClasses': [], 'WFWorkflowOutputContentItemClasses': [],
         'WFWorkflowHasOutputFallback': False, 'WFWorkflowHasShortcutInputVariables': False,
         'WFWorkflowImportQuestions': [{'ActionIndex': 0, 'Category': 'Parameter', 'DefaultValue': '', 'ParameterKey': 'WFTextActionText', 'Text': 'Paste your watch link from the Golf Toolkit app'}],
         'WFWorkflowActions': a}
    with open(f'{out}/{name}.shortcut', 'wb') as f: plistlib.dump(w, f, fmt=plistlib.FMT_BINARY)

shortcut('Golf', 'go', 4292093695, 59693)
shortcut('Golf Shot', 'shot', 463140863, 59446)
shortcut('Golf Score', 'score', 4271458815, 59470, ask='Your score on this hole?')
