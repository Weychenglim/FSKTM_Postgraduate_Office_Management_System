def sentence(text):
    """Text people typed, ready to be followed by another sentence."""
    text = text.strip()
    return text if text.endswith((".", "!", "?")) else f"{text}."
