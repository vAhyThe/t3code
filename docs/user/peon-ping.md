# Zvuky Peon Ping v českém forku

V nastavení projektu zapněte Peon Ping a vyberte zvukový balíček. Stejná volba je dostupná při přidávání, vytváření a klonování projektu. Nainstalované balíčky fungují i bez katalogu; další lze stáhnout a tlačítkem přehrávání poslechnout ukázku.

Peon Ping musí být nainstalovaný na počítači, kde agent pracuje. Webový a desktopový klient T3 přehrává vybraný hlas při dokončení úlohy, žádosti o vstup, chybě nebo dosažení limitu. Funguje to pro všechny poskytovatele, včetně Codex a instancí Claude s vlastní konfigurační složkou. Zvuk se přenáší z připojeného prostředí a přehraje se v klientovi T3 místo standardního upozornění. Bez balíčku nebo při chybě spojení zůstane standardní zvuk T3. Mobilní push oznámení používají nadále zvuk mobilní aplikace.

Nastavení se kopíruje do nových worktree, včetně worktree pro pull requesty. T3 svůj projektový konfigurační soubor vyřadí z Gitu. Existující ručně vytvořený soubor přepíše až po výslovném potvrzení.

Při prvním zapnutí můžete ztišit zvuky mimo vybrané projekty. Změnu lze vrátit v Nastavení → Oznámení. Hooky Claude Code jsou samostatná cesta přehrávání. Jejich pozastavení příkazem `peon pause` neblokuje zvuky T3; ponechte je pozastavené, pokud nechcete dvojí hlášení.

# Motiv Oblivion

Oblivion je součástí nabídky motivů v tomto forku. Zvolte jej v nastavení vzhledu nebo jako motiv konkrétního projektu. Motiv, vlastní CSS, animace, hodiny a změna ikony jsou určeny pro web a desktop; mobil zachovává své nativní palety. Animace respektují omezení pohybu a hodiny se při skrytém okně zastaví.

Zdroj motivu včetně vložených fontů a ikony je v `apps/web/src/themes/oblivion.json`; není závislý na místní složce `~/.t3`. Nastavení účtů a historie konverzací nejsou součástí repozitáře.

Na macOS ikona Oblivionu v Docku jemně pulzuje, když agent pracuje v některém připojeném prostředí. Po dokončení krátce problikne a v klidu zůstává statická. Při zapnutém omezení pohybu je statická i během práce.
