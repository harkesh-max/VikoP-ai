import sys, json, math, statistics, ast, operator
from fractions import Fraction
from decimal import Decimal, getcontext
import sympy as sp

getcontext().prec = 50
x, y, z = sp.symbols("x y z")
SAFE = {
    "x": x, "y": y, "z": z, "pi": sp.pi, "e": sp.E,
    "sqrt": sp.sqrt, "sin": sp.sin, "cos": sp.cos,
    "tan": sp.tan, "asin": sp.asin, "acos": sp.acos,
    "atan": sp.atan, "log": sp.log, "ln": sp.log,
    "exp": sp.exp, "abs": sp.Abs
}

def number(data, key, positive=False):
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(key + " must be numeric.")
    value = float(value)
    if not math.isfinite(value) or (positive and value <= 0):
        raise ValueError(key + " is outside the allowed range.")
    return value

def parse_expr(value):
    if not isinstance(value, str) or len(value) > 1000:
        raise ValueError("Expression must be text under 1000 characters.")
    try:
        tree = ast.parse(value.strip().replace("^", "**"), mode="eval")
    except Exception:
        raise ValueError("Invalid mathematical expression.")
    nodes = list(ast.walk(tree))
    if len(nodes) > 100 or max((getattr(n, "lineno", 1) for n in nodes), default=1) > 20:
        raise ValueError("Expression is too complex.")
    binary = {
        ast.Add: operator.add, ast.Sub: operator.sub,
        ast.Mult: operator.mul, ast.Div: operator.truediv,
        ast.Pow: operator.pow
    }
    unary = {ast.UAdd: operator.pos, ast.USub: operator.neg}
    functions = {
        "sqrt": sp.sqrt, "sin": sp.sin, "cos": sp.cos,
        "tan": sp.tan, "asin": sp.asin, "acos": sp.acos,
        "atan": sp.atan, "log": sp.log, "ln": sp.log,
        "exp": sp.exp, "abs": sp.Abs
    }

    def visit(node):
        if isinstance(node, ast.Expression):
            return visit(node.body)
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            if len(str(node.value)) > 100:
                raise ValueError("Numeric literal is too long.")
            return sp.Integer(node.value) if type(node.value) is int else sp.Float(node.value)
        if isinstance(node, ast.Name) and node.id in SAFE:
            return SAFE[node.id]
        if isinstance(node, ast.BinOp) and type(node.op) in binary:
            left, right = visit(node.left), visit(node.right)
            if isinstance(node.op, ast.Pow):
                if right.is_number is not True or abs(float(right)) > 100:
                    raise ValueError("Exponent is outside the allowed range.")
            return binary[type(node.op)](left, right)
        if isinstance(node, ast.UnaryOp) and type(node.op) in unary:
            return unary[type(node.op)](visit(node.operand))
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in functions and not node.keywords:
            if len(node.args) != 1:
                raise ValueError("Math functions require exactly one argument.")
            return functions[node.func.id](visit(node.args[0]))
        raise ValueError("Unsupported expression syntax.")
    return visit(tree)

def run(data):
    if not isinstance(data, dict):
        raise ValueError("Input must be an object.")
    op = data.get("operation")

    if op == "evaluate":
        expr = parse_expr(data.get("expression"))
        if expr.free_symbols:
            raise ValueError("Expression contains unresolved variables.")
        return {"exact": str(sp.simplify(expr)), "decimal": str(sp.N(expr, 30))}

    if op == "solve":
        equation = data.get("equation")
        variable = data.get("variable", "x")
        if variable not in ("x", "y", "z") or not isinstance(equation, str) or len(equation) > 1000:
            raise ValueError("Invalid equation or variable.")
        parts = equation.split("=")
        if len(parts) == 2:
            expr = parse_expr(parts[0]) - parse_expr(parts[1])
        elif len(parts) == 1:
            expr = parse_expr(parts[0])
        else:
            raise ValueError("Invalid equation format.")
        return {"solutions": [str(v) for v in sp.solve(expr, SAFE[variable])]}

    if op in ("differentiate", "integrate"):
        expr = parse_expr(data.get("expression"))
        variable = data.get("variable", "x")
        if variable not in ("x", "y", "z"):
            raise ValueError("Variable must be x, y, or z.")
        result = sp.diff(expr, SAFE[variable]) if op == "differentiate" else sp.integrate(expr, SAFE[variable])
        return {"exact": str(result), "decimal": str(sp.N(result, 20))}

    if op == "statistics":
        values = data.get("values")
        if not isinstance(values, list) or not 1 <= len(values) <= 10000:
            raise ValueError("Provide 1 to 10000 numeric values.")
        if any(isinstance(v, bool) or not isinstance(v, (int, float)) for v in values):
            raise ValueError("All values must be numeric.")
        nums = [float(v) for v in values]
        if not all(math.isfinite(v) for v in nums):
            raise ValueError("Values must be finite.")
        result = {
            "count": len(nums), "sum": math.fsum(nums),
            "mean": statistics.mean(nums), "median": statistics.median(nums),
            "population_variance": statistics.pvariance(nums),
            "population_sd": statistics.pstdev(nums)
        }
        if len(nums) > 1:
            result["sample_variance"] = statistics.variance(nums)
            result["sample_sd"] = statistics.stdev(nums)
        return result

    if op == "fraction":
        a, b = str(data.get("numerator")), str(data.get("denominator"))
        value = Fraction(a) / Fraction(b)
        return {"exact": str(value), "decimal": str(Decimal(value.numerator) / Decimal(value.denominator))}

    if op == "convert":
        value = number(data, "value")
        source, target = data.get("from"), data.get("to")
        units = {
            "m": ("length", 1), "km": ("length", 1000),
            "cm": ("length", .01), "mm": ("length", .001),
            "mi": ("length", 1609.344), "ft": ("length", .3048),
            "kg": ("mass", 1), "g": ("mass", .001), "lb": ("mass", .45359237),
            "s": ("time", 1), "min": ("time", 60), "h": ("time", 3600),
            "m/s": ("speed", 1), "km/h": ("speed", 1/3.6),
            "m^2": ("area", 1), "cm^2": ("area", .0001),
            "m^3": ("volume", 1), "L": ("volume", .001), "mL": ("volume", .000001),
            "J": ("energy", 1), "kJ": ("energy", 1000), "cal": ("energy", 4.184),
            "Pa": ("pressure", 1), "kPa": ("pressure", 1000), "bar": ("pressure", 100000)
        }
        if source not in units or target not in units or units[source][0] != units[target][0]:
            raise ValueError("Unsupported or incompatible units.")
        return {"value": value * units[source][1] / units[target][1], "unit": target}

    if op == "physics":
        calc = data.get("calculation")
        if calc == "velocity":
            return {"value": number(data, "distance") / number(data, "time", True), "unit": "m/s"}
        if calc == "acceleration":
            return {"value": (number(data, "final_velocity") - number(data, "initial_velocity")) / number(data, "time", True), "unit": "m/s^2"}
        if calc == "force":
            return {"value": number(data, "mass") * number(data, "acceleration"), "unit": "N"}
        if calc == "kinetic_energy":
            return {"value": 0.5 * number(data, "mass") * number(data, "velocity") ** 2, "unit": "J"}
        if calc == "potential_energy":
            return {"value": number(data, "mass") * number(data, "gravity", True) * number(data, "height"), "unit": "J"}
        if calc == "density":
            return {"value": number(data, "mass") / number(data, "volume", True), "unit": "kg/m^3"}
        raise ValueError("Unsupported physics calculation.")

    if op == "chemistry":
        calc = data.get("calculation")
        if calc == "moles":
            return {"value": number(data, "mass") / number(data, "molar_mass", True), "unit": "mol"}
        if calc == "molarity":
            return {"value": number(data, "moles") / number(data, "volume_liters", True), "unit": "mol/L"}
        if calc == "dilution":
            return {"value": number(data, "concentration1") * number(data, "volume1") / number(data, "volume2", True), "unit": "same concentration unit as input"}
        if calc == "stoichiometry":
            return {"value": number(data, "known_moles") * number(data, "product_coefficient", True) / number(data, "reactant_coefficient", True), "unit": "mol"}
        raise ValueError("Unsupported chemistry calculation.")

    raise ValueError("Unsupported operation.")

try:
    raw = sys.stdin.read(20001)
    if len(raw) > 20000:
        raise ValueError("Input exceeds 20000 characters.")
    data = json.loads(raw)
    result = run(data)
    output = {"ok": True, "result": result}
except Exception as exc:
    output = {"ok": False, "error": str(exc)[:500]}

print(json.dumps(output, ensure_ascii=False, allow_nan=False))
