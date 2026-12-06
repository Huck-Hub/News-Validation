const NavBar = ({
  isPage,
  setIsPage,
}: {
  isPage: boolean;
  setIsPage: (e:boolean) => void;
}) => {
  return (
    <div className="navbar">
      <button
        className={`nav-btn  ${isPage && "active"}`}
        onClick={() => {
          setIsPage(true);
        }}
      >
        Page
      </button>
      <button
        onClick={() => {
          setIsPage(false);
        }}
        className={`nav-btn  ${!isPage && "active"}`}
      >
        Text
      </button>
    </div>
  );
};

export default NavBar;
