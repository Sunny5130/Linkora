function Navbar() {
  return (
    <nav className="flex justify-between items-center p-4 bg-zinc-800">
      <h1 className="text-2xl font-bold">Linkora</h1>
      <div className="flex gap-2">
        <button className="px-3 py-1 rounded bg-gray-700">Dark</button>
        <button className="px-3 py-1 rounded bg-red-600">Logout</button>
      </div>
    </nav>
  );
}

export default Navbar;
