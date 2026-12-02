css=open('style.css').read(); eng=open('engine.js').read(); ui=open('ui.js').read()
html=f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>COOK OFF — The Chef's Game</title><style>{css}</style></head>
<body><div id="app"></div><div id="modal"></div><div class="toast" id="toast" style="display:none"></div>
<script>{eng}</script><script>{ui}</script></body></html>"""
open('cookoff.html','w').write(html); print(len(html))
