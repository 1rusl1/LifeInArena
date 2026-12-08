"""Compile the map's JASS and the reachable standard library to a per-match JS module."""

import argparse
import collections
import gzip
import json
import pathlib
import re

TOK = re.compile(
    r"""/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\$[0-9A-Fa-f]+|0[xX][0-9a-fA-F]+|(?:\d+\.\d*|\.\d+|\d+)|[A-Za-z_]\w*|!=|==|<=|>=|\n|[^\s]""",
    re.S,
)
TYPES = {"integer": "0", "real": "0", "boolean": "false", "string": '""'}
PREC = {
    "or": 1,
    "and": 2,
    "==": 3,
    "!=": 3,
    "<": 4,
    ">": 4,
    "<=": 4,
    ">=": 4,
    "+": 5,
    "-": 5,
    "*": 6,
    "/": 6,
}


def lines(source):
    row = []
    for match in TOK.finditer(source):
        token = match[0]
        if token.startswith(("//", "/*")):
            continue
        if token == "\n":
            if row:
                yield row
            row = []
        else:
            row.append(token)
    if row:
        yield row


def args(tokens):
    return (
        []
        if tokens == ["nothing"]
        else [(part[0], part[1]) for part in split(tokens, ",")]
    )


def split(tokens, sep):
    groups = [[]]
    for token in tokens:
        if token == sep:
            groups.append([])
        else:
            groups[-1].append(token)
    return groups


def string_literal(s):
    return re.sub(
        r"\\(.)",
        lambda m: {"n": "\n", "r": "\r", "t": "\t"}.get(m[1], m[1]),
        s[1:-1],
        flags=re.S,
    )


class Compiler:
    def __init__(self):
        self.globals = {}
        self.funcs = {}
        self.sign = {}
        self.roots = set()
        self.keep = set()
        self.global_keep = set()
        self.native_keep = set()

    def read(self, source, scenario=False):
        inside = False
        body = None
        for row in lines(source):
            if row[0] == "constant":
                row = row[1:]
            head = row[0]
            if head == "globals":
                inside = True
            elif head == "endglobals":
                inside = False
            elif head == "endfunction":
                body = None
            elif body is not None:
                body.append(row)
            elif inside:
                array = row[1] == "array"
                name = row[2 if array else 1]
                self.globals[name] = (
                    row[0],
                    array,
                    row[row.index("=") + 1 :] if "=" in row else [],
                )
                if scenario:
                    self.global_keep.add(name)
            elif head in ("native", "function"):
                name = row[1]
                self.sign[name] = row[-1]
                if head == "function":
                    body = []
                    self.funcs[name] = (
                        args(row[row.index("takes") + 1 : row.index("returns")]),
                        body,
                    )
                    if scenario:
                        self.roots.add(name)

    def select(self):
        self.keep.update(self.roots)
        seen = set()
        gseen = set()
        while self.keep - seen or self.global_keep - gseen:
            fs = self.keep - seen
            gs = self.global_keep - gseen
            seen |= fs
            gseen |= gs
            identifiers = set()
            for k in fs:
                for row in self.funcs[k][1]:
                    identifiers.update(row)
            for k in gs:
                identifiers.update(self.globals[k][2])
            self.keep.update(identifiers & self.funcs.keys())
            self.global_keep.update(identifiers & self.globals.keys())
            self.native_keep.update(
                (identifiers & self.sign.keys()) - self.funcs.keys()
            )
        self.sleepers = set()
        changed = True
        while changed:
            prev = len(self.sleepers)
            for k in self.keep - self.sleepers:
                if any(
                    any(
                        tok in self.sleepers
                        or tok in ("TriggerSleepAction", "TriggerSyncReady")
                        for tok in row
                    )
                    for row in self.funcs[k][1]
                ):
                    self.sleepers.add(k)
            changed = len(self.sleepers) > prev

    def expr(self, tokens, scope):
        at = 0

        def parse(min_prec=0):
            nonlocal at
            token = tokens[at]
            at += 1
            if token in ("not", "-", "+"):
                code, typ = parse(3 if token == "not" else 7)
                code = "(" + ({"not": "!"}).get(token, token) + code + ")"
                typ = "boolean" if token == "not" else typ
            elif token == "(":
                code, typ = parse()
                assert tokens[at] == ")"
                at += 1
            elif token == "function":
                code = "f_" + tokens[at]
                at += 1
                typ = "code"
            elif token in ("true", "false", "null"):
                code = "0" if token == "null" else token
                typ = "handle" if token == "null" else "boolean"
            elif token[0] == '"':
                code = json.dumps(string_literal(token), ensure_ascii=False)
                typ = "string"
            elif token[0] == "'":
                code = str(
                    int.from_bytes(
                        string_literal(token).encode("latin1"), "big", signed=False
                    )
                )
                typ = "integer"
            elif token.startswith("$") or token.startswith("0x"):
                code = str(int(token.replace("$", "0x"), 16))
                typ = "integer"
            elif token[0].isdigit() or token.startswith("."):
                code = token if "." in token else str(int(token))
                typ = "real" if "." in token else "integer"
            elif at < len(tokens) and tokens[at] == "(":
                at += 1
                parts = []
                if tokens[at] != ")":
                    while True:
                        val, _ = parse()
                        parts.append(val)
                        if tokens[at] != ",":
                            break
                        at += 1
                assert tokens[at] == ")"
                at += 1
                code = "f_" + token + "(" + ",".join(parts) + ")"
                typ = self.sign.get(token, "handle")
                if token in self.sleepers:
                    code = "(yield* " + code + ")"
            else:
                code = "v_" + token
                typ = scope.get(token, self.globals.get(token, ("handle",))[0])
                if at < len(tokens) and tokens[at] == "[":
                    at += 1
                    idx, _ = parse()
                    assert tokens[at] == "]"
                    at += 1
                    code += "[" + idx + "]"
            while (
                at < len(tokens) and tokens[at] in PREC and PREC[tokens[at]] >= min_prec
            ):
                op = tokens[at]
                at += 1
                rhs, rt = parse(PREC[op] + 1)
                code = "(" + code + {"and": "&&", "or": "||"}.get(op, op) + rhs + ")"
                if op == "/" and typ == rt == "integer":
                    code = "(" + code + "|0)"
                if op in ("or", "and", "!=", "==", "<", ">", "<=", ">="):
                    typ = "boolean"
                elif "real" in (typ, rt):
                    typ = "real"
            return code, typ

        if not tokens:
            return ""
        value, _ = parse()
        assert at == len(tokens), (tokens, at)
        return value

    def declaration(self, kind, name, array, value, scope):
        default = TYPES.get(kind, "0")
        val = (
            "api.array(" + default + ")"
            if array
            else (self.expr(value, scope) if value else default)
        )
        return "let v_" + name + "=" + val + ";"

    def emit(self):
        out = ["(function(api){", '"use strict";']
        add = out.append
        for name in sorted(self.native_keep):
            add(
                "const f_"
                + name
                + "=api.native("
                + json.dumps(name)
                + ","
                + json.dumps(self.sign[name])
                + ");"
            )
        for name, (kind, array, value) in self.globals.items():
            if name in self.global_keep:
                add(self.declaration(kind, name, array, value, {}))
        for name, (params, body) in self.funcs.items():
            if name not in self.keep:
                continue
            scope = {n: k for k, n in params}
            add(
                "function"
                + ("*" if name in self.sleepers else "")
                + " f_"
                + name
                + "("
                + ",".join("v_" + n for k, n in params)
                + "){"
            )
            ex = lambda t: self.expr(t, scope)
            for row in body:
                h, *r = row
                try:
                    if h == "local":
                        kind = r[0]
                        arr = r[1] == "array"
                        n = r[2 if arr else 1]
                        scope[n] = kind
                        add(
                            self.declaration(
                                kind,
                                n,
                                arr,
                                r[r.index("=") + 1 :] if "=" in r else [],
                                scope,
                            )
                        )
                    elif h == "set":
                        pos = r.index("=")
                        value = ex(r[pos + 1 :])
                        add(ex(r[:pos]) + "=" + value + ";")
                    elif h == "call":
                        if r[0] in ("TriggerSleepAction", "TriggerSyncReady"):
                            add("yield " + (ex(r[2:-1]) if len(r) > 3 else "0") + ";")
                        else:
                            add(ex(r) + ";")
                    elif h in ("if", "elseif"):
                        add(("if(" if h == "if" else "}else if(") + ex(r[:-1]) + "){")
                    elif h == "else":
                        add("}else{")
                    elif h in ("endif", "endloop"):
                        add("}")
                    elif h == "loop":
                        add(
                            'for(let guard=0;;){if(++guard>40000)throw Error("JASS loop '
                            + name
                            + '");'
                        )
                    elif h == "exitwhen":
                        add("if(" + ex(r) + ")break;")
                    elif h == "return":
                        add("return " + ex(r) + ";")
                    elif h == "debug":
                        pass
                    else:
                        raise ValueError(h)
                except Exception as e:
                    raise RuntimeError((name, row)) from e
            add("}")
        add(
            "return {functions:{"
            + ",".join(n + ":f_" + n for n in self.funcs if n in self.keep)
            + "},globals:{"
        )
        for n in sorted(self.global_keep):
            add("get " + n + "(){return v_" + n + "},set " + n + "(x){v_" + n + "=x},")
        add("}};})")
        return "\n".join(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("common", type=pathlib.Path)
    parser.add_argument("blizzard", type=pathlib.Path)
    parser.add_argument("map", type=pathlib.Path)
    parser.add_argument("output", type=pathlib.Path)
    a = parser.parse_args()
    c = Compiler()
    for path in (a.common, a.blizzard, a.map):
        source = path.read_text(encoding="utf-8-sig")
        if path == a.map:
            # 3.9c Infection promises half the spider cap per cast. Its loop
            # stops incrementing i at rank + 1 and hangs at ranks two and three.
            source = re.sub(
                r"(function K6v takes nothing returns nothing\b(?:(?!endfunction).)*?)exitwhen i==K9v",
                r"\1exitwhen i>K9v or i>KK",
                source,
                count=1,
                flags=re.S,
            )
        c.read(source, path == a.map)
    c.select()
    source = c.emit()
    a.output.write_bytes(gzip.compress(source.encode(), mtime=0))
    print(
        len(c.roots),
        "map functions,",
        len(c.keep) - len(c.roots),
        "library functions,",
        len(c.native_keep),
        "native calls",
    )
