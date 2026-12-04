type Person = { ref: string; name: string; birthYear: number; deathYear?: number; generation: number };
type Union = { partners: [string, string]; status: "married" | "divorced" | "widowed";
    startYear: number; endYear?: number };
type ParentChild = { parent: string; child: string; kind: "biological" | "adopted" | "step" };

/** A connected fictional family with unequal branch depth and five generations. */
export function exampleExtensiveFamily(): { action: "create"; objectType: "familyTree";
    people: Person[]; unions: Union[]; parentChild: ParentChild[] } {
    const people: Person[] = [];
    const unions: Union[] = [];
    const parentChild: ParentChild[] = [];
    const add = (name: string, birthYear: number, generation: number, deathYear?: number) => {
        const ref = name.toLowerCase().replace(/[^a-z]+/g, "-");
        people.push({ ref, name, birthYear, generation, ...(deathYear ? { deathYear } : {}) });
        return ref;
    };
    const marry = (a: string, b: string, startYear: number,
        status: Union["status"] = "married", endYear?: number) =>
        unions.push({ partners: [a, b], status, startYear, ...(endYear ? { endYear } : {}) });
    const child = (a: string, b: string | null, c: string) => {
        parentChild.push({ parent: a, child: c, kind: "biological" });
        if (b) parentChild.push({ parent: b, child: c, kind: "biological" });
    };
    const elias = add("Elias Rowan", 1924, 1, 2012);
    const ruth = add("Ruth Mercer", 1927, 1, 2018);
    marry(elias, ruth, 1947, "widowed", 2012);
    const daniel = add("Daniel Rowan", 1950, 2);
    const miriam = add("Miriam Rowan", 1953, 2);
    const samuel = add("Samuel Rowan", 1956, 2);
    const clara = add("Clara Rowan", 1960, 2);
    for (const person of [daniel, miriam, samuel, clara]) child(elias, ruth, person);
    const olivia = add("Olivia Bennett", 1952, 2);
    const arthur = add("Arthur Chen", 1951, 2);
    const lena = add("Lena Ortiz", 1959, 2);
    const priya = add("Priya Nair", 1961, 2);
    const felix = add("Felix Ward", 1958, 2);
    const theo = add("Theo Alvarez", 1963, 2);
    marry(daniel, olivia, 1973);
    marry(miriam, arthur, 1975);
    marry(samuel, lena, 1980, "divorced", 1988);
    marry(samuel, priya, 1989);
    marry(clara, felix, 1982, "divorced", 1991);
    marry(clara, theo, 1993);

    const hannah = add("Hannah Rowan", 1975, 3);
    const isaac = add("Isaac Rowan", 1978, 3);
    const nora = add("Nora Rowan", 1983, 3);
    for (const person of [hannah, isaac, nora]) child(daniel, olivia, person);
    const ada = add("Ada Chen", 1977, 3);
    const jonah = add("Jonah Chen", 1980, 3);
    const lia = add("Lia Chen", 1985, 3);
    for (const person of [ada, jonah, lia]) child(miriam, arthur, person);
    const eva = add("Eva Rowan", 1982, 3);
    const max = add("Max Rowan", 1985, 3);
    for (const person of [eva, max]) child(samuel, lena, person);
    const iris = add("Iris Rowan", 1990, 3);
    child(samuel, priya, iris);
    const arun = add("Arun Nair", 1984, 3);
    child(priya, null, arun);
    parentChild.push({ parent: samuel, child: arun, kind: "step" });
    const leo = add("Leo Ward", 1984, 3);
    const june = add("June Ward", 1987, 3);
    for (const person of [leo, june]) child(clara, felix, person);
    const milo = add("Milo Alvarez", 1994, 3);
    child(clara, theo, milo);
    const sofia = add("Sofia Patel", 1976, 3);
    const noah = add("Noah Price", 1974, 3);
    const emma = add("Emma Flores", 1979, 3);
    const quinn = add("Quinn Brooks", 1981, 3);
    const rosa = add("Rosa Silva", 1983, 3);
    const otto = add("Otto Fischer", 1980, 3);
    const maya = add("Maya Ibrahim", 1986, 3);
    const lucas = add("Lucas Grant", 1982, 3);
    const elena = add("Elena Costa", 1988, 3);
    marry(hannah, noah, 1997);
    marry(isaac, sofia, 2001);
    marry(ada, emma, 2002);
    marry(jonah, quinn, 2004);
    marry(eva, rosa, 2005);
    marry(max, otto, 2007);
    marry(leo, maya, 2008);
    marry(june, lucas, 2010);
    marry(arun, elena, 2011);

    const family = (a: string, b: string, names: [string, number][]) => names.map(([name, year]) => {
        const ref = add(name, year, 4); child(a, b, ref); return ref;
    });
    const [amelia, finn] = family(hannah, noah,
        [["Amelia Price", 1999], ["Finn Price", 2003], ["Hazel Price", 2006]]);
    family(isaac, sofia, [["Thea Rowan", 2004], ["Ellis Rowan", 2008]]);
    family(ada, emma, [["Ren Chen", 2006], ["Ava Chen", 2010]]);
    family(jonah, quinn, [["Nico Chen", 2008]]);
    const [ruby] = family(eva, rosa, [["Ruby Rowan", 2007], ["Kai Rowan", 2012]]);
    family(leo, maya, [["Luca Ward", 2010], ["Ines Ward", 2015]]);
    family(june, lucas, [["Mae Grant", 2012]]);
    family(arun, elena, [["Omar Nair", 2014]]);
    // Milo, Nora, Lia, Iris and several younger relatives have no partner or children.
    const zara = add("Zara Webb", 1998, 4);
    const ben = add("Ben Keller", 2000, 4);
    const chloe = add("Chloe Moss", 2001, 4);
    marry(amelia!, ben, 2021);
    marry(finn!, chloe, 2024);
    marry(ruby!, zara, 2025);
    const offspring = (a: string, b: string, name: string, year: number) => {
        const ref = add(name, year, 5); child(a, b, ref);
    };
    offspring(amelia!, ben, "Elise Keller", 2022);
    offspring(amelia!, ben, "Rowan Keller", 2025);
    offspring(finn!, chloe, "Poppy Price", 2025);
    offspring(ruby!, zara, "Mina Rowan", 2026);
    // Adoption is explicit; adoptive parents have no biological parent edge to this child.
    const otis = add("Otis Chen", 2014, 4);
    parentChild.push({ parent: ada, child: otis, kind: "adopted" },
        { parent: emma, child: otis, kind: "adopted" });
    return { action: "create", objectType: "familyTree", people, unions, parentChild };
}

/** A deterministic lineage for explicit one-child-per-couple requests. */
export function singleChildFamily(generations: number, foundingName: string, birthYear: number) {
    const surname = foundingName.trim().split(/\s+/).at(-1)!;
    const givenNames = ["Victor", "Julian", "Henry", "Oliver", "Nathan", "Daniel", "Leo"];
    const partnerNames = ["Eleanor", "Clara", "Mara", "Isabel", "Nora", "Sofia", "Amelia", "Lena"];
    const people: Person[] = [];
    const unions: Union[] = [];
    const parentChild: ParentChild[] = [];
    const currentYear = new Date().getFullYear();
    let parentRef = "";
    let parentPartnerRef = "";
    for (let generation = 1; generation <= generations; generation++) {
        const born = birthYear + (generation - 1) * 28;
        const partnerBorn = born + 1;
        const name = generation === 1 ? foundingName :
            `${givenNames[(generation - 2) % givenNames.length]} ${surname}`;
        const partnerName = `${partnerNames[(generation - 1) % partnerNames.length]} ${surname}`;
        const ref = `person-${generation}`;
        const partnerRef = `partner-${generation}`;
        const deathYear = born + 82 < currentYear ? born + 82 : undefined;
        people.push({ ref, name, birthYear: born, generation,
            ...(deathYear === undefined ? {} : { deathYear }) });
        if (generation > 1) {
            parentChild.push({ parent: parentRef, child: ref, kind: "biological" },
                { parent: parentPartnerRef, child: ref, kind: "biological" });
        }
        if (generation < generations) {
            const partnerDeathYear = partnerBorn + 84 < currentYear ? partnerBorn + 84 : undefined;
            people.push({ ref: partnerRef, name: partnerName, birthYear: partnerBorn, generation,
                ...(partnerDeathYear === undefined ? {} : { deathYear: partnerDeathYear }) });
            const firstDeath = Math.min(deathYear ?? Infinity, partnerDeathYear ?? Infinity);
            unions.push({ partners: [ref, partnerRef], status: firstDeath < Infinity ? "widowed" : "married",
                startYear: partnerBorn + 21,
                ...(firstDeath < Infinity ? { endYear: firstDeath } : {}) });
        }
        parentRef = ref;
        parentPartnerRef = partnerRef;
    }
    return { action: "create" as const, objectType: "familyTree" as const,
        people, unions, parentChild, showGenerationLabels: false, showLegend: false, showDates: false };
}
