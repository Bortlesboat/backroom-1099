"""Fast checks of the back room's scripts, with no sandbox. Run: python3 -m unittest discover tests"""
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "rooms/back-room/scripts"))
from build import party, person  # noqa: E402
from common import card_names, check_number, clean_name  # noqa: E402


class BackRoom(unittest.TestCase):
    def test_names_split_the_way_the_irs_columns_want_them(self):
        for name, want in {
            "Jane Frost": ("Jane", "", "Frost", ""), "Robert Downey Jr.": ("Robert", "", "Downey", "Jr"), "Robert Downey, Jr.": ("Robert", "", "Downey", "Jr"),
            "Jos\u00e9 N\u00fa\u00f1ez": ("Jose", "", "Nunez", ""), "Conan O'Brien": ("Conan", "", "OBrien", ""), "Conan O\u2019Brien": ("Conan", "", "OBrien", ""),
            "Mary Ann Smith-Jones III": ("Mary", "Ann", "Smith-Jones", "III"), "S\u00f8ren Stra\u00dfe": ("Soren", "", "Strasse", ""),
        }.items():
            self.assertEqual(person(name), want, name)

    def test_an_unclear_name_goes_back_to_the_owner(self):
        for name in ["Cher", "Smith, John", "Ann and Bob Lee", "Ann & Bob Lee", "John Smith 3rd", "\u5c71\u7530 \u592a\u90ce", "", "Jr."]:
            self.assertIsNone(person(name), name)
        who = {"name": "Smith, John", "type": "individual", "street": "1 Example St", "city": "Dover", "state": "DE", "zip": "19901"}
        self.assertEqual(party("Recipient", who, "SSN", "951135046"), (None, "name_does_not_fit"))

    def test_a_number_typed_on_the_name_line_is_taken_out(self):
        for name in ["Silver Bell Bookkeeping 951-13-5046", "Silver Bell Bookkeeping (951 13 5046)", "951135046 Silver Bell Bookkeeping"]:
            self.assertEqual(card_names(name, "")[0], "Silver Bell Bookkeeping", name)
        for name, business in [("The Very Long Name Of A Bookkeeper 951-13-5046", ""), ("Ann Example", "The Very Long Name Of A Bookkeeper 951135046"), ("Ann 951 13", "Bee 5046")]:
            self.assertNotRegex("".join(card_names(name, business)[:2]), r"\d", "part of a number stays behind")
        self.assertEqual(card_names("Studio 54", "Studio 54 LLC"), ("Studio 54", "Studio 54 LLC", False))

    def test_accents_are_not_odd_text(self):
        self.assertEqual(clean_name("Jos\u00e9  N\u00fa\u00f1ez"), ("Jose Nunez", False))
        self.assertTrue(clean_name("Ann <script>")[1])

    def test_pretend_and_real_numbers_never_mix(self):
        for n in ["951135046", "900160001"]:
            self.assertEqual((check_number("SSN", n, True), check_number("SSN", n, False)), ("ok", "invalid"))
        for n in ["951175046", "951195046"]:  # the IRS uses these for its own temporary numbers
            self.assertEqual((check_number("SSN", n, True), check_number("SSN", n, False)), ("invalid", "invalid"))
        self.assertEqual((check_number("EIN", "071234567", True), check_number("EIN", "071234567", False)), ("ok", "invalid"))


if __name__ == "__main__":
    unittest.main()
